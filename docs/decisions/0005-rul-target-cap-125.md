# ADR-0005: Piecewise-linear RUL target capped at 125 cycles

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
Training engines run to failure, so each training row's true remaining life is simply `last cycle − current cycle`. Early in an engine's life, though, no fault has developed yet, and the sensors look the same whether the engine has 300 cycles left or 150. A model trained on raw linear RUL has to guess the engine's total lifetime from healthy data, which it cannot know. Training engines in FD003 last 145 to 525 cycles (`dataset.train_engine_cycles` in `ml/artifacts/metrics.json`). The target also sets what the dashboard can say: one number per engine that the maintenance planner (step 3) will act on.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Linear RUL, uncapped | No assumptions. Matches the raw definition | Large, unlearnable error on healthy early-life rows dominates the loss. Pushes models to learn fleet-average lifetimes instead of degradation |
| B. Piecewise linear, capped at 125 | Constant "healthy" value until degradation becomes visible, then linear. A widely used value, so results stay comparable to common practice | The model can never predict above 125. Test engines whose true RUL is above the cap are under-predicted by design |
| C. Piecewise linear, capped at 130 | Also used in the literature | No evidence that it suits FD003 better than 125. Fewer directly comparable results |
| D. A per-engine knee (detect where degradation starts and cap there) | Closer to the physics | Needs a change-point detector, a new tuning problem and a second thing to reproduce in C#. Out of scope for the time box |
| E. Health classes (healthy / warning / critical) instead of RUL | Simple for the UI | Throws away the number the planner needs. The JD asks for maintenance scheduling, which needs a horizon in cycles |

## Decision
Option B: `RUL_target = min(cycles to failure, 125)`. Predictions are clamped to [0, 125], in Python evaluation and in the C# service. The cap is stored as `rul_cap` in `ml/artifacts/feature_spec.json`, and the C# side reads it from there.

## Why this is the best choice here
- The piecewise-linear target was introduced for C-MAPSS by Heimes (2008). Babu et al. (2016) adopt it and say it guards against over-estimating RUL, which is the costly direction under the PHM08 score.
- 125 is a conventional choice in later deep-learning work on C-MAPSS (not checked here against a paper's full text), which lets the panel compare our numbers with what they may have seen.
- For our product, "≥ 125 cycles" is a useful message in itself ("no sign of degradation yet"). The UI can show it as a healthy state rather than as a precise number.
- Option D would be more principled, but it adds a second model to keep in parity with C#.

## Trade-offs we accept
- 15 of the 100 test engines have a true RUL above 125. The highest is 145 (`test_evaluation` in `ml/artifacts/metrics.json`). A capped model cannot reach these values, so we report RMSE against the official uncapped truth (primary, 15.63 for the selected model) and against truth capped at 125 (secondary, 14.26). Both numbers are in `metrics.json` (corrected 2026-12-25: this record first quoted 14.53 and 13.01, from before the ADR-0010 retrain).
- The cap is a modelling assumption, not a property of the engines. The UI must not present 125 as a measured lifetime.
- The cap value was not tuned for FD003.

## How we would revisit it
If the planner needs horizons longer than 125 cycles, or if FD004 or other data shows a clearly different degradation onset, compare caps (for example 115/125/130/145) with grouped CV (ADR-0004), or move to per-engine knee detection.

## What supports the cap (added 2026-12-25)
Neither this record nor the [literature survey](../literature.md) depends on the exact cap that Li et al. used.

- Heimes (2008) and Babu et al. (2016) are the sources for the **capped piecewise-linear target**, not for the number. Babu gives no value in its text and says it "is different for each data-set". Heimes's full text was not checked.
- **125 itself is a conventional choice.** Our grouped cross-validation (ADR-0004) and test figures are measured with the cap at 125. No other cap was compared, so they do not show that 125 is better than another value.

## References
- F. O. Heimes, "Recurrent neural networks for remaining useful life estimation," 2008 International Conference on Prognostics and Health Management (PHM08), pp. 1–6. DOI: https://doi.org/10.1109/PHM.2008.4711422 (bibliographic details confirmed by web search on 2026-12-22).
- G. S. Babu, P. Zhao, X.-L. Li, "Deep Convolutional Neural Network Based Regression Approach for Estimation of Remaining Useful Life," DASFAA 2016, LNCS 9642, pp. 214–228. DOI: https://doi.org/10.1007/978-3-319-32025-0_14. Full text checked on 2026-12-22: Section 2 attributes the piecewise-linear model to Heimes and says the maximum value "is different for each data-set". Eq. 1 is the PHM08 score with constants 13 and 10.
- X. Li, Q. Ding, J.-Q. Sun, "Remaining useful life estimation in prognostics using deep convolution neural networks," Reliability Engineering & System Safety 172 (2018) 1–11. DOI: https://doi.org/10.1016/j.ress.2017.11.021. Secondary sources credit this paper with the 125-cycle cap; its full text was not checked (see "What supports the cap" above).
