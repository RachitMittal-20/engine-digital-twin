# ADR-0004: Validate by engine with 5-fold GroupKFold; test once on the official test set

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
The training set has 24,720 rows, but they come from only 100 engines. Each row is one cycle of one engine, and neighbouring cycles of the same engine are almost identical. This is especially true of our 30-cycle window features, where two neighbouring rows share 29 of their 30 input cycles. If rows from the same engine land in both the training and the validation split, the model is validated on near-copies of what it trained on, and the error estimate comes out too optimistic. We need a validation score to choose between models (ADR-0007), plus one honest final number for the panel. The official test set (100 engines truncated before failure, true RUL in `RUL_FD003.txt`) is the only data that matches the deployed use case: predicting from a partial history.

## Options considered
| Option | For | Against |
|---|---|---|
| A. 5-fold `GroupKFold` grouped by unit id, on all training rows | No engine is ever on both sides. Every engine is validated once. Five estimates give a spread as well as a mean | Five refits per model, which takes about a minute in total |
| B. A single 80/20 split by unit id | Simplest. One refit | Only 20 validation engines. One split gives one noisy number with no spread, so a ranking between close models could be luck |
| C. Row-level `KFold` or a random row split | Standard library default | Leaks engine identity and overlapping windows across the split. CV error would be optimistic and could favour models that memorise engines |
| D. Time-ordered split inside each engine (early cycles train, late cycles validate) | Looks like forecasting | Still trains and validates on the same engines. It also puts every validation row in late life, which does not match the test set's mix of truncation points |
| E. Choose the model on the official test set | Matches the final metric directly | Spends the only untouched data on selection, so the reported test number would no longer be an honest estimate |

## Decision
Option A. Run 5-fold `GroupKFold` with `groups = unit id` over every training row, and choose the model on mean CV RMSE. Then refit on all 100 training engines and score the official test set **once**, at the last recorded cycle of each test engine, against `RUL_FD003.txt`. `train.py` asserts that no unit appears in both the train and validation indices of any fold.

## Why this is the best choice here
The leakage risk comes from how C-MAPSS is built (many correlated rows per engine) and from our window features, so the split must follow engine boundaries. Of the engine-level options, five folds give each model a mean and a fold-to-fold spread (`rmse_std` in `ml/artifacts/metrics.json`). That spread lets us say whether the gap between two models is meaningful, which a single 80/20 split cannot. Keeping the test set out of selection keeps the number we show the panel honest.

## Trade-offs we accept
- CV RMSE and test RMSE measure different things. CV scores every cycle of each held-out engine, and many of those rows sit on the flat, capped part of the target, which is easy to predict. The test set scores one late-life point per engine. The two numbers are therefore not interchangeable: the selected model scores 11.51 in CV and 15.63 on test (`metrics.json`; corrected 2026-12-25: this record first quoted 11.14 and 14.53, from before the ADR-0010 retrain). The README explains this.
- Hyperparameters were fixed in advance, not tuned with nested CV, to fit the time box. CV is used only to rank four fixed models.
- `GroupKFold` without shuffling gives one deterministic grouping. A different grouping would move the fold numbers a little.

## How we would revisit it
If we start tuning hyperparameters, move to nested grouped CV, or keep a separate engine-level hold-out for tuning. If the CV ranking and the test ranking ever disagree, report both and investigate before trusting either.
