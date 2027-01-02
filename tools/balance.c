// Balance solver for Knüffel: how many points is each face of the bonus die worth?
//
//   gcc -O3 -march=native -fopenmp tools/balance.c -o /tmp/balance -lm
//   /tmp/balance yellow|red|blue [games] [name=value ...]     e.g. /tmp/balance red 40000 hunt=25
//
// 1. Solves the whole 13-round game exactly (dynamic programming over "used fields" x "upper sum"),
//    with one of the six bonuses drawn uniformly each round.
// 2. Plays many games with that perfect strategy and measures, in every position reached, how much
//    each bonus adds compared to a turn without a bonus.
// 3. Repeats the comparison for a simple "human" strategy that only looks at the current turn.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <omp.h>
#define IDS 924
#define NB 17
enum { NONE, SIX, REROLL, NUDGE, FLAT, PERCENT, COLOUR, UPPER, LOWER, HUNT, JOKER, COMBO };
#define MOVE(z) ((z)==NUDGE||(z)==JOKER)
#define OK(z,a,b) ((z)==JOKER?(a)!=(b):abs((a)-(b))%4==1) // the nudge goes round: 6 and 1 are neighbours
static const char *NAME[NB] = {"none","six","reroll","nudge","flat","percent","colour","upper","lower","hunt","joker","three","four","house","small","large","knueffel"};
static int flat = 7, percent = 30, colour = 2, extra = 2, upper = 10, lower = 10, hunt = 25, combo[6] = {10, 27, 25, 18, 35, 100}; // the values used in the game
static int set[6] = { SIX, REROLL, NUDGE, FLAT, PERCENT, COLOUR };
static const int RED[6] = { REROLL, NUDGE, UPPER, LOWER, HUNT, JOKER };
static signed char cnt[IDS][6]; static int size_[IDS], sum_[IDS], add_[IDS][6], rem_[IDS][6], n_ids;
static int base5[IDS][13];
static double pts[NB][IDS][13];      // total points of this turn per bonus, dice, field
static float V[1 << 13][64];
static int find(const int *c) { for (int i = 0; i < n_ids; i++) { int k = 0; while (k < 6 && cnt[i][k] == c[k]) k++; if (k == 6) return i; } return -1; }
static void gen(int pos, int left, int *c) {
  if (pos == 5) { c[5] = left; for (int k = 0; k < 6; k++) cnt[n_ids][k] = c[k]; n_ids++; return; }
  for (int i = 0; i <= left; i++) { c[pos] = i; gen(pos + 1, left - i, c); }
}
static int run(const signed char *c) { int b = 0, r = 0; for (int i = 0; i < 6; i++) { r = c[i] ? r + 1 : 0; if (r > b) b = r; } return b; }
static int score(int id, int f) {
  const signed char *c = cnt[id]; int m = 0, two = 0, three = 0;
  for (int i = 0; i < 6; i++) { if (c[i] > m) m = c[i]; two |= c[i] == 2; three |= c[i] == 3; }
  if (f < 6) return c[f] * (f + 1);
  switch (f) {
    case 6: return m >= 3 ? sum_[id] : 0;
    case 7: return m >= 4 ? sum_[id] : 0;
    case 8: return two && three ? 25 : 0;
    case 9: return run(c) >= 4 ? 30 : 0;
    case 10: return run(c) >= 5 ? 40 : 0;
    case 11: return m == 5 ? 50 : 0;
    default: return sum_[id];
  }
}
static void init(void) {
  int c[6];
  for (int k = 0; k <= 6; k++) gen(0, k, c);
  for (int i = 0; i < n_ids; i++) for (int k = 0; k < 6; k++) { size_[i] += cnt[i][k]; sum_[i] += cnt[i][k] * (k + 1); }
  for (int i = 0; i < n_ids; i++) for (int d = 0; d < 6; d++) {
    for (int k = 0; k < 6; k++) c[k] = cnt[i][k];
    c[d]++; add_[i][d] = size_[i] < 6 ? find(c) : -1; c[d] -= 2; rem_[i][d] = c[d] >= 0 ? find(c) : -1;
  }
  for (int i = 0; i < n_ids; i++) if (size_[i] == 5) for (int f = 0; f < 13; f++) {
    int b = score(i, f), kinds = 0; for (int k = 0; k < 6; k++) kinds += cnt[i][k] > 0;
    base5[i][f] = b;
    for (int z = 0; z < NB; z++) pts[z][i][f] = b;
    if (b) { pts[FLAT][i][f] += flat; pts[PERCENT][i][f] += floor(b * percent / 100.0 + .5); pts[COLOUR][i][f] += colour * kinds; if (f<6) pts[UPPER][i][f]+= upper; else pts[LOWER][i][f]+= lower; if (f==8||f==10||f==11) pts[HUNT][i][f]+= hunt;
      for (int k = 0; k < 6; k++) if (score(i, 6 + k)) pts[COMBO + k][i][f] += combo[k]; }
  }
  for (int i = 0; i < n_ids; i++) if (size_[i] == 6) for (int f = 0; f < 13; f++) {
    int b = 0; for (int d = 0; d < 6; d++) if (rem_[i][d] >= 0 && base5[rem_[i][d]][f] > b) b = base5[rem_[i][d]][f];
    base5[i][f] = b; pts[SIX][i][f] = b;
  }
}
static double after(int mask, int up, int f, int base, int myopic) {
  static const double par[13] = {2.1,5.3,8.6,12.2,15.7,19.2,21.7,13.1,22.6,29.5,32.7,16.9,22};
  if (myopic) return -par[f];
  int u = f < 6 ? up + base : up; if (u > 63) u = 63;
  return V[mask | 1 << f][u];
}
typedef struct { double w[2][6][IDS], e[2][6][IDS]; int bf[IDS]; } Turn; // [nudge left][rolls left]
static double solve(Turn *t, int mask, int up, int z, int myopic) {
  int n = z == SIX ? 6 : 5, rolls = z == REROLL ? 3 + extra : 3, lo = n == 6 ? 462 : 210, hi = n == 6 ? 924 : 462;
  static __thread double b[IDS];
  for (int i = lo; i < hi; i++) {
    double best = -1e9; int bf = 0;
    for (int f = 0; f < 13; f++) if (!(mask >> f & 1)) { double v = pts[z][i][f] + after(mask, up, f, base5[i][f], myopic); if (v > best) best = v, bf = f; }
    t->w[0][0][i] = best; t->bf[i] = bf;
  }
  for (int nu = 0; nu <= MOVE(z); nu++) for (int r = 0; r < rolls; r++) {
    double *w = t->w[nu][r], *e = t->e[nu][r];
    if (r) for (int i = 0; i < hi; i++) { b[i] = t->e[nu][r-1][i]; for (int d = 0; d < 6; d++) if (rem_[i][d] >= 0 && b[rem_[i][d]] > b[i]) b[i] = b[rem_[i][d]]; }
    for (int i = lo; i < hi; i++) {
      if (r) w[i] = b[i]; else if (nu) w[i] = t->w[0][0][i];
      if (nu) for (int d = 0; d < 6; d++) if (cnt[i][d]) for (int q = 0; q < 6; q++) if (OK(z,d,q)) {
        double v = t->w[0][r][add_[rem_[i][d]][q]]; if (v > w[i]) w[i] = v; }
      e[i] = w[i];
    }
    for (int i = lo - 1; i >= 0; i--) { double s = 0; for (int d = 0; d < 6; d++) s += e[add_[i][d]]; e[i] = s / 6; }
  }
  return t->e[MOVE(z)][rolls - 1][0];
}
static unsigned rnd(unsigned long long *s) { *s ^= *s << 13; *s ^= *s >> 7; *s ^= *s << 17; return (unsigned)(*s >> 32); }
static int bestkeep(const double *e, int id, double *bv) { // best sub-multiset of id
  int best = id; if (e[id] > *bv) *bv = e[id]; else best = -1;
  for (int d = 0; d < 6; d++) if (rem_[id][d] >= 0) { int k = bestkeep(e, rem_[id][d], bv); if (k >= 0) best = k; }
  return best;
}
// plays one turn with the solved tables; returns dice id
static int play(Turn *t, int z, unsigned long long *s) {
  int n = z == SIX ? 6 : 5, r = z == REROLL ? 2 + extra : 2, nu = MOVE(z), id = 0;
  while (size_[id] < n) id = add_[id][rnd(s) % 6];
  for (;;) {
    if (nu) { int to = -1; double keep = r ? -1e9 : t->w[0][0][id]; if (r) bestkeep(t->e[1][r-1], id, &keep);
      for (int d = 0; d < 6; d++) if (cnt[id][d]) for (int q = 0; q < 6; q++) if (OK(z,d,q)) { int x = add_[rem_[id][d]][q]; if (t->w[0][r][x] > keep + 1e-9) keep = t->w[0][r][x], to = x; }
      if (to >= 0) { id = to; nu = 0; } }
    if (!r) return id;
    double bv = -1e9; int k = bestkeep(t->e[nu][r-1], id, &bv);
    if (k == id) return id;
    id = k; while (size_[id] < n) id = add_[id][rnd(s) % 6]; r--;
  }
}
int main(int argc, char **argv) {
  struct { const char *name; int *value; } knobs[] = {{"flat",&flat},{"percent",&percent},{"colour",&colour},{"extra",&extra},{"upper",&upper},{"lower",&lower},{"hunt",&hunt},
    {"three",&combo[0]},{"four",&combo[1]},{"house",&combo[2]},{"small",&combo[3]},{"large",&combo[4]},{"knueffel",&combo[5]}};
  if (argc > 1 && !strcmp(argv[1], "red")) memcpy(set, RED, sizeof set);
  if (argc > 1 && !strcmp(argv[1], "blue")) for (int i = 0; i < 6; i++) set[i] = COMBO + i;
  int games = argc > 2 ? atoi(argv[2]) : 40000;
  for (int i = 3; i < argc; i++) for (int k = 0; k < 13; k++) {
    size_t n = strlen(knobs[k].name); if (!strncmp(argv[i], knobs[k].name, n) && argv[i][n] == '=') *knobs[k].value = atoi(argv[i] + n + 1); }
  init();
  for (int u = 63; u < 64; u++) V[8191][u] = 35;
  for (int used = 12; used >= 0; used--) {
    #pragma omp parallel for schedule(dynamic, 1)
    for (int m = 0; m < 8192; m++) if (__builtin_popcount(m) == used) {
      static __thread Turn t;
      for (int u = 0; u < 64; u++) { double s = 0; for (int q = 0; q < 6; q++) s += solve(&t, m, u, set[q], 0); V[m][u] = s / 6; }
    }
  }
printf("%s die\nperfect play, expected score: %.1f\n", set[0] == SIX ? "yellow" : set[0] == COMBO ? "blue" : "red", V[0][0]);
  for (int myopic = 0; myopic < 2; myopic++) {
    double gain[NB] = {0}, early[NB] = {0}, sd[NB] = {0}, mean[NB] = {0};
    if (!myopic) {
      #pragma omp parallel for schedule(dynamic, 16) reduction(+:gain[:NB],early[:NB])
      for (int g = 0; g < games / 4; g++) {
        static __thread Turn t; unsigned long long s = 88172645463325252ULL + g * 7919ULL; for (int i = 0; i < 20; i++) rnd(&s);
        int mask = 0, up = 0;
        for (int r = 0; r < 13; r++) {
          double v0 = solve(&t, mask, up, NONE, 0);
          for (int q = 0; q < 6; q++) { int z = set[q]; double d = solve(&t, mask, up, z, 0) - v0; gain[z] += d; if (r < 6) early[z] += d; }
          int z = set[rnd(&s) % 6]; solve(&t, mask, up, z, 0); int id = play(&t, z, &s), f = t.bf[id];
          if (f < 6) { up += base5[id][f]; if (up > 63) up = 63; } mask |= 1 << f;
        }
      }
      puts("\nperfect play: points one bonus turn is worth (all rounds | rounds 1-6 | rounds 7-13)");
      int k = games / 4; for (int q = 0, z; q < 6; q++) z = set[q], printf("  %-8s %5.2f | %5.2f | %5.2f\n", NAME[z], gain[z]/k/13, early[z]/k/6, (gain[z]-early[z])/k/7);
    } else {
      for (int q = -1; q < 6; q++) { int z = q < 0 ? NONE : set[q]; double a = 0, q = 0;
        #pragma omp parallel for schedule(dynamic, 16) reduction(+:a,q)
        for (int g = 0; g < games; g++) {
          static __thread Turn t; unsigned long long s = 99172645463325252ULL + g * 104729ULL; for (int i = 0; i < 20; i++) rnd(&s);
          int mask = 0, up = 0; double tot = 0;
          for (int r = 0; r < 13; r++) { solve(&t, mask, up, z, 1); int id = play(&t, z, &s), f = t.bf[id]; tot += pts[z][id][f]; if (f < 6) up += base5[id][f]; mask |= 1 << f; }
          if (up >= 63) tot += 35; a += tot; q += tot * tot;
        }
        mean[z] = a / games; sd[z] = sqrt(q / games - mean[z] * mean[z]); }
      printf("\nsimple play: same bonus in all 13 rounds (without bonus %.1f points)\n", mean[0]);
      for (int q = 0, z; q < 6; q++) z = set[q], printf("  %-8s %+5.2f per turn\n", NAME[z], (mean[z]-mean[0])/13);
    }
  }
}
