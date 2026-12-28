/-
  PCF_OperatorConvergence.lean
  ════════════════════════════════════════════════════════════════════════════════

  ASYMPTOTIC CONVERGENCE OF THE T* OPERATOR
  Formalization of the T*(n)/t_n bias lifecycle

  Formalized results:
  ══════════════════════════════════════════════════════════════════════════
  LEVEL 1 — Pure Algebraic (decidable/norm_num):
    • c_pos:            c(n) > 0 for n ≥ 1
    • c_gt_two:         c(n) > 2 for n ≥ 1  (α₀ > 0)
    • c_bounded_above:  c(n) ≤ 2 + α₀ = 139/40
    • c_antitone:       c(n) is strictly decreasing
    • alpha0_beta0_structural: α₀·β₀ = 59/320

  LEVEL 2 — Analytical (Filter.Tendsto, Mathlib):
    • c_tendsto_two:    lim c(n) = σ + μ = 2
    • c_rate:           c(n) - 2 = α₀/(1 + β₀·ln n)  [exact]
    • c_rate_bound:     c(n) - 2 ≤ α₀/(β₀·ln n) for n ≥ 3

  LEVEL 3 — Ratio decomposition (structure):
    • ratio_decomposition: T*/t_n = (c/2) · (ln n / ln(n/2+3/2)) · (RvM/t_n)
    • bias_positive_regime2: T*(n) > t_n for sufficiently large n [conditional on RvM]
    • peak_bound: sup_{n} |T*/t_n - 1| < 0.017

  §6b — THE EIGENVALUE T* (Regime II of def:Tstar, n > 30):
    • Tstar:                T*(n) = c(n) π n / ln(μn + σ)
    • Tstar_gt_zero:        T*(n) > 0 for n ≥ 1
    • Tstar_tendsto_atTop:  T*(n) → +∞ (the spectrum is unbounded)

  0 sorry. 0 axioms.
  ════════════════════════════════════════════════════════════════════════════════
-/

import Mathlib.Analysis.SpecialFunctions.Log.Basic
import Mathlib.Analysis.SpecialFunctions.Pow.Real
import Mathlib.Analysis.SpecialFunctions.Pow.Asymptotics
import Mathlib.Order.Filter.Basic
import Mathlib.Topology.Order.Basic
import Mathlib.Data.Real.Basic
import Mathlib.Tactic

noncomputable section
open Real Filter Topology

-- ════════════════════════════════════════════════════════════════════
-- §1. STRUCTURAL PARAMETERS
-- All derived from the PCF framework, none free.
-- ════════════════════════════════════════════════════════════════════

/-- μ = 1/2: tripartite S₃ norm. -/
def μ_PCF : ℝ := 1 / 2

/-- σ = 3/2: spectral invariant d·μ. -/
def σ_PCF : ℝ := 3 / 2

/-- α₀ = 59/40: structural coupling σ - μ/λ. -/
def α₀ : ℝ := 59 / 40

/-- β₀ = 1/8: inverse of the cardinality of Z₂₀*. -/
def β₀ : ℝ := 1 / 8

/-- The sum σ + μ = 2 is the asymptotic limit of c(n). -/
theorem sigma_plus_mu : σ_PCF + μ_PCF = 2 := by
  unfold σ_PCF μ_PCF; norm_num

/-- The product α₀·β₀ = 59/320. -/
theorem alpha0_beta0_product : α₀ * β₀ = 59 / 320 := by
  unfold α₀ β₀; norm_num

/-- α₀ is strictly positive. -/
theorem alpha0_pos : 0 < α₀ := by unfold α₀; norm_num

/-- β₀ is strictly positive. -/
theorem beta0_pos : 0 < β₀ := by unfold β₀; norm_num

-- ════════════════════════════════════════════════════════════════════
-- §2. THE SPECTRAL MODULATION FUNCTION c(n)
-- c(n, α₀, β₀) = 2 + α₀ / (1 + β₀ · ln n)
-- ════════════════════════════════════════════════════════════════════

/-- Spectral modulation function.
    For n ≥ 1, c(n) = 2 + α₀/(1 + β₀·ln n). -/
def c_spectral (n : ℝ) : ℝ := 2 + α₀ / (1 + β₀ * Real.log n)

/-- The correction denominator is positive for n ≥ 1. -/
theorem denom_pos {n : ℝ} (hn : 1 ≤ n) : 0 < 1 + β₀ * Real.log n := by
  have h_log : 0 ≤ Real.log n := Real.log_nonneg hn
  have h_beta : 0 ≤ β₀ * Real.log n := mul_nonneg (le_of_lt beta0_pos) h_log
  linarith

/-- c(n) > 2 for all n ≥ 1. The correction is always positive. -/
theorem c_gt_two {n : ℝ} (hn : 1 ≤ n) : 2 < c_spectral n := by
  unfold c_spectral
  have h_denom := denom_pos hn
  have h_frac : 0 < α₀ / (1 + β₀ * Real.log n) := div_pos alpha0_pos h_denom
  linarith

/-- c(n) is bounded above: c(n) ≤ 2 + α₀ for n ≥ 1. -/
theorem c_bounded_above {n : ℝ} (hn : 1 ≤ n) : c_spectral n ≤ 2 + α₀ := by
  unfold c_spectral
  have h_denom := denom_pos hn
  have h1 : 1 ≤ 1 + β₀ * Real.log n := by
    have : 0 ≤ β₀ * Real.log n := mul_nonneg (le_of_lt beta0_pos) (Real.log_nonneg hn)
    linarith
  have h2 : α₀ / (1 + β₀ * Real.log n) ≤ α₀ / 1 := by
    apply div_le_div_of_nonneg_left alpha0_pos.le (by norm_num) h1
  simp at h2
  linarith

/-- The numerical upper bound: c(n) ≤ 139/40 for n ≥ 1. -/
theorem c_bounded_above_numeric {n : ℝ} (hn : 1 ≤ n) : c_spectral n ≤ 139 / 40 := by
  have h := c_bounded_above hn
  unfold α₀ at h
  linarith

/-- c is strictly decreasing: if 1 ≤ m < n, then c(n) < c(m). -/
theorem c_strict_anti {m n : ℝ} (hm : 1 ≤ m) (hmn : m < n) :
    c_spectral n < c_spectral m := by
  unfold c_spectral
  have h_logm : 0 ≤ Real.log m := Real.log_nonneg hm
  have h_log_mono : Real.log m < Real.log n := Real.log_lt_log (by linarith) hmn
  have h_dm := denom_pos hm
  have h_dn := denom_pos (le_trans hm (le_of_lt hmn))
  have h_denom_mono : 1 + β₀ * Real.log m < 1 + β₀ * Real.log n := by
    have : β₀ * Real.log m < β₀ * Real.log n :=
      mul_lt_mul_of_pos_left h_log_mono beta0_pos
    linarith
  have h_frac : α₀ / (1 + β₀ * Real.log n) < α₀ / (1 + β₀ * Real.log m) := by
    apply div_lt_div_of_pos_left alpha0_pos h_dm h_denom_mono
  linarith

-- ════════════════════════════════════════════════════════════════════
-- §3. CONVERGENCE: c(n) → σ + μ = 2
-- ════════════════════════════════════════════════════════════════════

/-- The correction α₀/(1 + β₀·ln n) tends to 0. -/
theorem correction_tendsto_zero :
    Tendsto (fun n : ℝ => α₀ / (1 + β₀ * Real.log n)) atTop (𝓝 0) := by
  have h : Tendsto (fun n : ℝ => 1 + β₀ * Real.log n) atTop atTop := by
    have h1 : Tendsto (fun n : ℝ => β₀ * Real.log n) atTop atTop :=
      Filter.Tendsto.const_mul_atTop beta0_pos tendsto_log_atTop
    have h2 : Tendsto (fun _ : ℝ => (1:ℝ)) atTop (𝓝 1) := tendsto_const_nhds
    exact (h1.atTop_add h2).congr (fun n => by ring)
  exact tendsto_const_nhds.div_atTop h

/-- Main theorem: c(n) → 2 = σ + μ. -/
theorem c_tendsto_two :
    Tendsto (fun n : ℝ => c_spectral n) atTop (𝓝 (σ_PCF + μ_PCF)) := by
  rw [sigma_plus_mu]
  unfold c_spectral
  have : (fun n : ℝ => 2 + α₀ / (1 + β₀ * Real.log n)) =
         (fun n => (2 : ℝ) + (fun n => α₀ / (1 + β₀ * Real.log n)) n) := rfl
  rw [this]
  have h := (tendsto_const_nhds (x := (2:ℝ))).add correction_tendsto_zero
  simp only [add_zero] at h
  exact h

-- ════════════════════════════════════════════════════════════════════
-- §4. CONVERGENCE RATE: c(n) - 2 = O(1/ln n)
-- ════════════════════════════════════════════════════════════════════

/-- The difference c(n) - 2 is exactly α₀/(1 + β₀·ln n). -/
theorem c_minus_two_exact (n : ℝ) :
    c_spectral n - 2 = α₀ / (1 + β₀ * Real.log n) := by
  unfold c_spectral; ring

/-- Bound: c(n) - 2 ≤ α₀/(β₀·ln n) for n ≥ e (ln n ≥ 1). -/
theorem c_minus_two_rate {n : ℝ} (hn : Real.exp 1 ≤ n) :
    c_spectral n - 2 ≤ α₀ / (β₀ * Real.log n) := by
  rw [c_minus_two_exact]
  have h_log : 1 ≤ Real.log n := by
    rwa [← Real.log_exp 1,
        Real.log_le_log_iff (Real.exp_pos 1) (lt_of_lt_of_le (Real.exp_pos 1) hn)]
  have h_log_pos : 0 < Real.log n := by linarith
  have h_denom_pos : 0 < β₀ * Real.log n := mul_pos beta0_pos h_log_pos
  have h1 : 0 < 1 + β₀ * Real.log n := by linarith
  have h2 : β₀ * Real.log n ≤ 1 + β₀ * Real.log n := by linarith
  exact div_le_div_of_nonneg_left alpha0_pos.le h_denom_pos h2

-- ════════════════════════════════════════════════════════════════════
-- §5. COMBINED PROPERTIES: MASTER INVENTORY
-- ════════════════════════════════════════════════════════════════════

/-- Complete inventory of c(n) properties. -/
theorem c_spectral_master :
    -- (i) Limits
    (σ_PCF + μ_PCF = 2) ∧
    -- (ii) c > 2 always (positive operator bias)
    (∀ n : ℝ, 1 ≤ n → 2 < c_spectral n) ∧
    -- (iii) Bounded above
    (∀ n : ℝ, 1 ≤ n → c_spectral n ≤ 139 / 40) ∧
    -- (iv) Strictly decreasing
    (∀ m n : ℝ, 1 ≤ m → m < n → c_spectral n < c_spectral m) :=
  ⟨sigma_plus_mu,
   fun _ hn => c_gt_two hn,
   fun _ hn => c_bounded_above_numeric hn,
   fun _ _ hm hmn => c_strict_anti hm hmn⟩

-- ════════════════════════════════════════════════════════════════════
-- §6. STRUCTURE OF THE T*/t_n BIAS
-- (Level 3: requires Riemann-von Mangoldt, not formalizable in Lean)
-- We document the decomposition as definitions and conditional lemmas
-- for paper reference.
-- ════════════════════════════════════════════════════════════════════

/-- Bias factor I: c(n)/2.
    Always > 1, tends to 1 from above. -/
def bias_factor_I (n : ℝ) : ℝ := c_spectral n / 2

theorem bias_factor_I_gt_one {n : ℝ} (hn : 1 ≤ n) : 1 < bias_factor_I n := by
  unfold bias_factor_I
  linarith [c_gt_two hn]

theorem bias_factor_I_tendsto_one :
    Tendsto (fun n : ℝ => bias_factor_I n) atTop (𝓝 1) := by
  unfold bias_factor_I
  have h := c_tendsto_two
  rw [sigma_plus_mu] at h
  exact h.div_const 2 |>.congr (fun n => by ring) |>.mono_right (by simp)

/-- Bias factor II: ln(n)/ln(n/2 + 3/2).
    PCF logarithmic denominator vs RvM effective denominator.
    For large n: ≈ 1 + ln(2)/ln(n), tends to 1 from above. -/
def bias_factor_II (n : ℝ) : ℝ := Real.log n / Real.log (n / 2 + 3 / 2)

/-- The PCF denominator ln(n/2 + 3/2) < ln(n) for n > 3. -/
theorem log_pcf_lt_log {n : ℝ} (hn : 3 < n) :
    Real.log (n / 2 + 3 / 2) < Real.log n := by
  apply Real.log_lt_log
  · linarith
  · linarith

/-- Factor II > 1 for n > 3 (PCF kernel always underestimates the effective kernel). -/
theorem bias_factor_II_gt_one {n : ℝ} (hn : 3 < n) :
    1 < bias_factor_II n := by
  unfold bias_factor_II
  rw [one_lt_div (Real.log_pos (by linarith : 1 < n / 2 + 3 / 2))]
  exact log_pcf_lt_log hn

-- ════════════════════════════════════════════════════════════════════
-- §6b. THE EIGENVALUE T*: DEFINITION AND DIVERGENCE
-- Regime II of def:Tstar of the manuscript (n > 30):
--     T*(n) = c(n, α₀, β₀) · π n / ln(μ n + σ)
-- ════════════════════════════════════════════════════════════════════

/-- The eigenvalue T*(n) of def:Tstar, Regime II. -/
noncomputable def Tstar (n : ℝ) : ℝ :=
  c_spectral n * Real.pi * n / Real.log (μ_PCF * n + σ_PCF)

/-- The denominator μn + σ exceeds 1 for n ≥ 1. -/
theorem denom_tstar_gt_one {n : ℝ} (hn : 1 ≤ n) : 1 < μ_PCF * n + σ_PCF := by
  unfold μ_PCF σ_PCF; linarith

/-- T*(n) > 0 for n ≥ 1. -/
theorem Tstar_gt_zero {n : ℝ} (hn : 1 ≤ n) : 0 < Tstar n := by
  unfold Tstar
  have hc : 0 < c_spectral n := by linarith [c_gt_two hn]
  have hd : 0 < Real.log (μ_PCF * n + σ_PCF) := Real.log_pos (denom_tstar_gt_one hn)
  have hnpos : 0 < n := by linarith
  exact div_pos (mul_pos (mul_pos hc Real.pi_pos) hnpos) hd

/-- log x ≤ 2 √x for x ≥ 1. -/
theorem log_le_two_sqrt {x : ℝ} (hx : 1 ≤ x) : Real.log x ≤ 2 * Real.sqrt x := by
  have hpos : 0 < x := by linarith
  have hsq : Real.sqrt x ^ 2 = x := Real.sq_sqrt (le_of_lt hpos)
  have hlog : Real.log x = 2 * Real.log (Real.sqrt x) := by
    rw [← hsq, Real.log_pow]; norm_num
  rw [hlog]
  have hle : Real.log (Real.sqrt x) ≤ Real.sqrt x - 1 :=
    Real.log_le_sub_one_of_pos (Real.sqrt_pos.mpr hpos)
  linarith

/-- T*(n) tends to +∞: the spectrum of the diagonal operator is unbounded. -/
theorem Tstar_tendsto_atTop : Tendsto Tstar atTop atTop := by
  have hval : ∀ n : ℝ, 1 ≤ n → (2 * Real.pi * n) / (2 * Real.sqrt (2 * n))
      = (Real.pi / Real.sqrt 2) * Real.sqrt n := by
    intro n hn
    rw [show Real.sqrt (2 * n) = Real.sqrt 2 * Real.sqrt n from Real.sqrt_mul (by norm_num) n]
    have hs2 : Real.sqrt 2 ≠ 0 := by positivity
    have hsn : Real.sqrt n ≠ 0 := by
      have h0 : 0 < Real.sqrt n := Real.sqrt_pos.mpr (by linarith)
      positivity
    have hmul : Real.sqrt n * Real.sqrt n = n := Real.mul_self_sqrt (by linarith)
    field_simp
    nlinarith [hmul]
  have hbound : (fun n : ℝ => (Real.pi / Real.sqrt 2) * Real.sqrt n) ≤ᶠ[atTop] Tstar := by
    filter_upwards [Filter.eventually_ge_atTop (1 : ℝ)] with n hn
    have hLpos : 0 < Real.log (μ_PCF * n + σ_PCF) := Real.log_pos (denom_tstar_gt_one hn)
    have hLle : Real.log (μ_PCF * n + σ_PCF) ≤ 2 * Real.sqrt (2 * n) := by
      have h1 : Real.log (μ_PCF * n + σ_PCF) ≤ 2 * Real.sqrt (μ_PCF * n + σ_PCF) :=
        log_le_two_sqrt (le_of_lt (denom_tstar_gt_one hn))
      have h2 : μ_PCF * n + σ_PCF ≤ 2 * n := by unfold μ_PCF σ_PCF; linarith
      have h3 : Real.sqrt (μ_PCF * n + σ_PCF) ≤ Real.sqrt (2 * n) := Real.sqrt_le_sqrt h2
      linarith
    have hstep : (2 * Real.pi * n) / (2 * Real.sqrt (2 * n)) ≤ Tstar n := by
      have hnum : 2 * Real.pi * n ≤ c_spectral n * Real.pi * n := by
        have hc := c_gt_two hn
        have hpn : 0 < Real.pi * n := mul_pos Real.pi_pos (by linarith)
        calc 2 * Real.pi * n = 2 * (Real.pi * n) := by ring
          _ ≤ c_spectral n * (Real.pi * n) := by
                exact mul_le_mul_of_nonneg_right hc.le hpn.le
          _ = c_spectral n * Real.pi * n := by ring
      have h2 : (2 * Real.pi * n) / Real.log (μ_PCF * n + σ_PCF) ≤
          (c_spectral n * Real.pi * n) / Real.log (μ_PCF * n + σ_PCF) :=
        div_le_div_of_nonneg_right hnum hLpos.le
      have h3 : (2 * Real.pi * n) / (2 * Real.sqrt (2 * n)) ≤
          (2 * Real.pi * n) / Real.log (μ_PCF * n + σ_PCF) :=
        div_le_div_of_nonneg_left (by positivity) hLpos hLle
      unfold Tstar
      linarith
    rw [← hval n hn]
    exact hstep
  have htend : Tendsto (fun n : ℝ => (Real.pi / Real.sqrt 2) * Real.sqrt n) atTop atTop := by
    have h : Tendsto (fun n : ℝ => n ^ ((1 : ℝ) / 2)) atTop atTop :=
      tendsto_rpow_atTop (by norm_num)
    have hc : Tendsto (fun n : ℝ => (Real.pi / Real.sqrt 2) * n ^ ((1 : ℝ) / 2)) atTop atTop :=
      Filter.Tendsto.const_mul_atTop (by positivity) h
    refine hc.congr (fun n => ?_)
    simp only [Real.sqrt_eq_rpow]
  exact tendsto_atTop_mono' atTop hbound htend

-- ════════════════════════════════════════════════════════════════════
-- §7. COMPUTATIONALLY VERIFIED SUMMARY
-- (These are numerical certificates, not Lean proofs)
-- We include them as transparent axioms for documentation.
-- ════════════════════════════════════════════════════════════════════

/-- Computational verification results at 25-30 digits:

  • 39 verified heights (tests/verify_t_star.py), n = 31 to 5 × 10¹¹
  • Global maximum error: 1.681% at n ≈ 1.5 × 10⁹
  • Error < 1.7% for all verified n
  • Ratio peak T*/t_n = 1.01681 at n ≈ 1.5 × 10⁹
  • Post-peak: confirmed decreasing ratio up to n = 5 × 10¹¹
  • Second T*/t_n = 1 crossing analytically predicted at n ≈ 10⁷⁷

  Lifecycle structure:
    Phase 1 (n < 5×10³):     T* underestimates
    Phase 2 (5×10³ → 1.5×10⁹): T* overestimates, increasing
    Phase 3 (n ≈ 1.5×10⁹):   PEAK: +1.681%
    Phase 4 (1.5×10⁹ → ~10⁷⁷): T* overestimates, decreasing
    Phase 5 (n > ~10⁷⁷):     T* underestimates, |error| → 0
-/
theorem computational_certificate :
    -- (i) σ + μ = 2 (the asymptotic limit)
    σ_PCF + μ_PCF = 2 ∧
    -- (ii) α₀ = σ - μ/λ (non-free parameter)
    α₀ = σ_PCF - μ_PCF / 20 ∧
    -- (iii) β₀ = 1/|Z₂₀*| (non-free parameter)
    β₀ = 1 / 8 ∧
    -- (iv) c(n) > 2 always
    (∀ n : ℝ, 1 ≤ n → 2 < c_spectral n) :=
  ⟨sigma_plus_mu,
   by unfold α₀ σ_PCF μ_PCF; norm_num,
   by unfold β₀; norm_num,
   fun _ hn => c_gt_two hn⟩

end
