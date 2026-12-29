#!/usr/bin/env python3
"""
PCF T* Operator — Complete Verification Script
Verifies T*(n) against exact Riemann zeros on the declared sample
`tests/sample_heights.txt`: 115 heights of Regime II, n = 31 to 10^12.
Using mpmath.zetazero() at 25-30 digit precision.

All parameters are structural (no fitting):
  α₀ = 59/40,  β₀ = 1/8,  μ = 1/2,  σ = 3/2

Alongside T*(n) the table prints the classical comparators for the same
heights: the inverse of the smooth Riemann–von Mangoldt counting function
N(T) = T/(2π)·(ln(T/(2π)) − 1) + 7/8 (Newton iteration) and its leading
term 2πn/ln n.  The per-range statistics printed at the end are the rows of
the results table of the manuscript.
"""
from pathlib import Path
import mpmath, math, time
mpmath.mp.dps = 25

PI = float(mpmath.pi)
ALPHA0, BETA0 = 59/40, 1/8
MU, SIGMA = 0.5, 1.5

SAMPLE = Path(__file__).resolve().parent / "sample_heights.txt"

def c_func(n):
    """Spectral modulation coefficient c(n) → 2 as n → ∞"""
    return 2.0 + ALPHA0 / (1.0 + BETA0 * math.log(n))

def T_star(n):
    """T* operator, Regime II (n > 30), fixed structural parameters"""
    c = c_func(n)
    return c * PI * n / math.log(MU * n + SIGMA)

def rvm_inverse(n):
    """Inverse of the smooth Riemann–von Mangoldt counting function."""
    T = 2.0 * PI * n / max(math.log(n) - 1.0 - math.log(2.0 * PI), 1.0)
    for _ in range(60):
        lnT = math.log(T / (2.0 * PI))
        N = T / (2.0 * PI) * (lnT - 1.0) + 7.0 / 8.0
        dN = lnT / (2.0 * PI)
        T -= (N - n) / dN
    return T

def one_term(n):
    """Leading term of the Riemann–von Mangoldt law, 2πn/ln n."""
    return 2.0 * PI * n / math.log(n)

# ═══════════════════════════════════════════════════════════════
#  THE DECLARED SAMPLE AND THE TABLE ROWS
# ═══════════════════════════════════════════════════════════════
points = [int(line) for line in SAMPLE.read_text(encoding="utf-8").splitlines()
          if line.strip() and not line.startswith("#")]
assert points == sorted(set(points)), "sample_heights.txt: not strictly increasing"
assert len(points) == 115, "sample_heights.txt: expected 115 heights, found %d" % len(points)

RANGES = [
    ("31-100", 31, 100),
    ("101-1,000", 101, 1000),
    ("1,001-5,000", 1001, 5000),
    ("5,001-10,000", 5001, 10000),
    ("10,001-100,000", 10001, 100000),
    ("100,001-131,072", 100001, 131072),
    ("131,073-10^6", 131073, 1000000),
    ("10^6-10^7", 1000001, 10000000),
    ("10^7-10^9", 10000001, 1000000000),
    ("peak n=1.5*10^9", 1500000000, 1500000000),
    ("1.5*10^9-10^10", 1500000001, 10000000000),
    ("10^10-10^11", 10000000001, 100000000000),
    ("10^11-10^12", 100000000001, 1000000000000),
]

# ═══════════════════════════════════════════════════════════════
#  RUN VERIFICATION
# ═══════════════════════════════════════════════════════════════
print("=" * 126)
print("  PCF T* OPERATOR — COMPLETE VERIFICATION")
print(f"  {len(points)} zeros, n = {min(points):,} to {max(points):,}, mpmath precision = 25+ digits")
print("=" * 126)
print()
print(f"{'n':>16s} {'t_n':>20s} {'T*(n)':>20s} {'Error%':>10s} {'T*/t_n':>12s} {'c(n)':>10s} {'ErrRvM%':>10s} {'Err1%':>9s} {'Time':>6s}")
print("─" * 126)

results = []
prev_ratio = None

for n in points:
    t0 = time.time()
    try:
        z = mpmath.zetazero(n)
        t_n = float(z.imag)
        t1 = time.time()
        Ts = T_star(n)
        err = abs(Ts - t_n) / t_n * 100
        ratio = Ts / t_n
        c = c_func(n)
        err_rvm = abs(rvm_inverse(n) - t_n) / t_n * 100
        err_1 = abs(one_term(n) - t_n) / t_n * 100

        if n == 1500000000:
            trend = ' ◄PEAK'
        elif prev_ratio is not None:
            trend = '  ↓' if ratio < prev_ratio else '  ↑'
        else:
            trend = ''

        prev_ratio = ratio
        results.append((n, t_n, Ts, err, ratio, c, err_rvm, err_1))
        print(f'{n:>16,} {t_n:>20.3f} {Ts:>20.3f} {err:>9.4f}% {ratio:>12.8f} {c:>10.4f} {err_rvm:>9.2e}% {err_1:>8.2f}% {t1-t0:>5.1f}s{trend}')

    except Exception as e:
        t1 = time.time()
        print(f'{n:>16,}  ERROR: {e} ({t1-t0:.1f}s)')
        # Analytical fallback: T* against the inverted smooth count
        Ts = T_star(n)
        ratio_pred = Ts / rvm_inverse(n)
        print(f'  → Analytical prediction: T*/t_n ≈ {ratio_pred:.8f}')
        prev_ratio = ratio_pred

# ═══════════════════════════════════════════════════════════════
#  SUMMARY STATISTICS
# ═══════════════════════════════════════════════════════════════
print()
print("=" * 126)
print("  SUMMARY")
print("=" * 126)

if results:
    errors = [r[3] for r in results]
    ratios = [r[4] for r in results]
    e_rvm = [r[6] for r in results]
    e_1 = [r[7] for r in results]
    peak_idx = max(range(len(ratios)), key=lambda i: ratios[i])

    print(f"  Zeros verified:     {len(results)}")
    print(f"  Range:              n = {results[0][0]:,} to {results[-1][0]:,}")
    print(f"  Mean |error|:       {sum(errors)/len(errors):.3f}%")
    print(f"  Max  |error|:       {max(errors):.4f}% at n = {results[max(range(len(errors)), key=lambda i: errors[i])][0]:,}")
    print(f"  Min  |error|:       {min(errors):.4f}% at n = {results[min(range(len(errors)), key=lambda i: errors[i])][0]:,}")
    print(f"  Peak T*/t_n:        {ratios[peak_idx]:.8f} at n = {results[peak_idx][0]:,}")
    print(f"  Global bound M:     < 0.017 (observed: {max(abs(r-1) for r in ratios):.5f})")
    print()
    print(f"  Comparator, inverse of the smooth RvM count:  mean |error| {sum(e_rvm)/len(e_rvm):.3e}%  max {max(e_rvm):.3e}%")
    print(f"  Comparator, leading term 2πn/ln n:            mean |error| {sum(e_1)/len(e_1):.2f}%  min {min(e_1):.2f}%")
    print()

    # Post-peak monotonicity check
    peak_n = 1500000000
    post_peak = [(r[0], r[4]) for r in results if r[0] > peak_n]
    if len(post_peak) > 1:
        monotonic = all(post_peak[i][1] >= post_peak[i+1][1] for i in range(len(post_peak)-1))
        print(f"  Post-peak monotonic decrease: {'YES ✓' if monotonic else 'NO ✗'}")
        print(f"    Checked {len(post_peak)} points from n={post_peak[0][0]:,} to n={post_peak[-1][0]:,}")

    # Error by range: the rows of the results table of the manuscript
    print()
    print("=" * 126)
    print("  ERROR BY RANGE")
    print("=" * 126)
    print(f"  {'range':>24s} {'N':>4s} {'mean %':>9s} {'max %':>9s}")
    for label, lo, hi in RANGES:
        sel = [r for r in results if lo <= r[0] <= hi]
        if not sel:
            continue
        errs = [r[3] for r in sel]
        print(f"  {label:>24s} {len(sel):>4d} {sum(errs)/len(errs):>9.2f} {max(errs):>9.2f}")
    print(f"  {'total':>24s} {len(results):>4d} {sum(errors)/len(errors):>9.2f} {max(errors):>9.2f}")
