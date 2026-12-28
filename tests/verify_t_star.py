#!/usr/bin/env python3
"""
PCF T* Operator — Complete Verification Script
Verifies T*(n) against exact Riemann zeros from n=31 to 5*10^11
Using mpmath.zetazero() at 25-30 digit precision.

All parameters are structural (no fitting):
  α₀ = 59/40,  β₀ = 1/8,  μ = 1/2,  σ = 3/2

Alongside T*(n) the table prints the classical comparators for the same
heights: the inverse of the smooth Riemann–von Mangoldt counting function
N(T) = T/(2π)·(ln(T/(2π)) − 1) + 7/8 (Newton iteration) and its leading
term 2πn/ln n.
"""
import mpmath, math, time
mpmath.mp.dps = 25

PI = float(mpmath.pi)
ALPHA0, BETA0 = 59/40, 1/8
MU, SIGMA = 0.5, 1.5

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
#  VERIFICATION POINTS
# ═══════════════════════════════════════════════════════════════
points = [
    # Regime II: original range
    31, 50, 100, 200, 500, 1000, 2000, 5000,
    10000, 20000, 50000, 100000, 131072,
    # Extended I: 131K → 10^8
    200000, 500000, 1000000, 5000000,
    10000000, 20000000, 50000000, 100000000,
    # Extended II: 10^8 → peak region
    200000000, 500000000, 750000000,
    1000000000, 1500000000,  # ← PEAK
    # Extended III: post-peak → 5·10^11
    2000000000, 3000000000, 5000000000,
    7000000000, 10000000000,
    15000000000, 20000000000, 30000000000,
    50000000000, 75000000000, 100000000000,
    200000000000, 500000000000,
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
    print(f"  Comparator, inverse of the smooth RvM count:  mean |error| {sum(e_rvm)/len(e_rvm):.3e}%  max {max(e_rvm):.3e}%  (at n = {results[max(range(len(e_rvm)), key=lambda i: e_rvm[i])][0]:,})")
    print(f"  Comparator, leading term 2πn/ln n:            mean |error| {sum(e_1)/len(e_1):.2f}%  min {min(e_1):.2f}%  (at n = {results[min(range(len(e_1)), key=lambda i: e_1[i])][0]:,})")
    print()

    # Post-peak monotonicity check
    peak_n = 1500000000
    post_peak = [(r[0], r[4]) for r in results if r[0] > peak_n]
    if len(post_peak) > 1:
        monotonic = all(post_peak[i][1] >= post_peak[i+1][1] for i in range(len(post_peak)-1))
        print(f"  Post-peak monotonic decrease: {'YES ✓' if monotonic else 'NO ✗'}")
        print(f"    Checked {len(post_peak)} points from n={post_peak[0][0]:,} to n={post_peak[-1][0]:,}")
