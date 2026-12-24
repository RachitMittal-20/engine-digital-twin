# Predicting the remaining useful life of turbofan engines: a short survey

## The question

Remaining useful life (RUL) is the number of operating cycles left before a machine can no longer do its job. A good estimate lets maintenance be planned before a failure without throwing away parts that still have life in them. Si et al. [3] review the statistical, data-driven ways of estimating it. This survey covers methods for turbofan engines, mostly on one public benchmark.

## The benchmark: C-MAPSS

Run-to-failure records from real aircraft engines are scarce, because safety-critical engines are not run until they break. Most work uses data from C-MAPSS, a NASA engine simulation. Saxena et al. [1] describe how damage is made to grow inside the engine's modules: a health index is the smallest of several operating margins, and the engine fails when it reaches zero. Data made this way was used for the 2008 Prognostics and Health Management (PHM08) challenge, and the C-MAPSS subsets FD001 to FD004 became the usual benchmark. Arias Chao et al. [2] later published a richer set, often called N-CMAPSS, with flight conditions recorded on a commercial jet and labelled fault classes.

## Classic data-driven approaches

Several early methods grew out of the PHM08 challenge.

- **Similarity.** Wang et al. [4] compare a test unit with stored run-to-failure histories. This is easy to explain and needs no physics model, but it relies on the library holding units that aged in a similar way.
- **Neural networks with filtering.** Peel [5] describes a winning entry: an ensemble of neural networks combined through a Kalman filter.
- **Recurrent networks.** Heimes [6] trains a recurrent network with backpropagation through time, an extended Kalman filter method and evolutionary algorithms. Babu et al. [9] credit this paper with the piecewise-linear target: RUL is held constant while the engine is healthy and only then falls. It suits the data, since healthy readings say little about how far away failure is.

A general-purpose family is boosted decision trees. Friedman's gradient boosting [7] builds a model as a sum of small trees, each reducing the error that is left, and LightGBM [8] made this much faster on large data. Trees do not read a time series by themselves: a person has to summarise each window of readings into features.

## Deep-learning approaches

Deep networks move that summarising step into the model.

- **Convolutional networks.** Babu et al. [9] convolve and pool along the time axis of all sensors, and report better accuracy than the algorithms they compare with. Li et al. [12] use a deeper network on windows of normalised raw data, with no hand-made features, and report strong results on C-MAPSS.
- **Deep belief ensembles.** Zhang et al. [10] evolve several networks under more than one objective and combine them with weights found by differential evolution.
- **LSTM networks.** Zheng et al. [11] use Long Short-Term Memory networks, which carry a state from cycle to cycle and so can use the order of the readings, not only their summary.

## Comparing results

Published scores are hard to compare. Ramasso and Saxena [13] looked back at more than seventy publications, found that missing benchmarks and misread datasets had made comparison difficult, and offered the PHM08 winners as baselines. The target cap, whether the true RUL is capped too, and which cycles are scored all change the number.

## How this project relates

This project replays FD003 (one operating condition, fan and high-pressure compressor faults) and predicts engine RUL with scikit-learn's histogram gradient boosting, which [describes itself as inspired by LightGBM](https://scikit-learn.org/stable/modules/generated/sklearn.ensemble.HistGradientBoostingRegressor.html). The inputs are the last value, mean, standard deviation and slope of each non-constant sensor over the last 30 cycles.

The reasons are practical, set by a four-day time box:

- The features are simple formulas, so the C# service can compute exactly what Python computed, and a test can prove it.
- The model converts to ONNX, and the conversion was checked on every row.
- Training needs no GPU and runs in about a minute on a laptop, which left time for the service, the dashboard and the 3D twin.

Tree models are also known to be strong on medium-sized tabular data [14], but that benchmark is not about RUL or sensor series, so it supports the choice only loosely.

Our test RMSE, in cycles against the uncapped true RUL ([metrics.json](../ml/artifacts/metrics.json)):

| Model | Test RMSE |
|---|---|
| Predict the mean | 45.07 |
| Ridge regression | 19.61 |
| Histogram gradient boosting (chosen) | 15.63 |
| Random forest | 15.59 |

The chosen model is not the best on the test set. It was chosen on cross-validation by engine, where its gap to the random forest is smaller than the spread between folds, so their ranking is not firm. We trained no deep model and tuned no hyperparameters, so we make no claim about trees against networks. Nor do we set our scores beside published ones: capping the truth at 125 alone moves ours from 15.63 to 14.26.

What we would try next:

1. A one-dimensional CNN and an LSTM on the raw 30-cycle windows, with the same engine-grouped cross-validation and ONNX export.
2. Quantile predictions, so each engine gets an interval and the planner's fixed 30-cycle margin can follow the model's uncertainty.
3. Nested grouped tuning, including the window length and the target cap.
4. FD002, FD004 (six operating conditions, so per-condition normalisation) and N-CMAPSS [2].

## References

1. A. Saxena, K. Goebel, D. Simon, N. Eklund. "Damage propagation modeling for aircraft engine run-to-failure simulation." *Int. Conf. on Prognostics and Health Management (PHM08)*, 2008. <https://doi.org/10.1109/PHM.2008.4711414>
2. M. Arias Chao, C. Kulkarni, K. Goebel, O. Fink. "Aircraft engine run-to-failure dataset under real flight conditions for prognostics and diagnostics." *Data* 6(1):5, 2021. <https://doi.org/10.3390/data6010005>
3. X.-S. Si, W. Wang, C.-H. Hu, D.-H. Zhou. "Remaining useful life estimation: a review on the statistical data driven approaches." *European Journal of Operational Research* 213(1):1–14, 2011. <https://doi.org/10.1016/j.ejor.2010.11.018>
4. T. Wang, J. Yu, D. Siegel, J. Lee. "A similarity-based prognostics approach for remaining useful life estimation of engineered systems." *PHM08*, 2008. <https://doi.org/10.1109/PHM.2008.4711421>
5. L. Peel. "Data driven prognostics using a Kalman filter ensemble of neural network models." *PHM08*, 2008. <https://doi.org/10.1109/PHM.2008.4711423>
6. F. O. Heimes. "Recurrent neural networks for remaining useful life estimation." *PHM08*, 2008. <https://doi.org/10.1109/PHM.2008.4711422>
7. J. H. Friedman. "Greedy function approximation: a gradient boosting machine." *The Annals of Statistics* 29(5):1189–1232, 2001. <https://doi.org/10.1214/aos/1013203451>
8. G. Ke, Q. Meng, T. Finley, T. Wang, W. Chen, W. Ma, Q. Ye, T.-Y. Liu. "LightGBM: a highly efficient gradient boosting decision tree." *Advances in Neural Information Processing Systems 30*, 2017. <https://papers.nips.cc/paper_files/paper/2017/hash/6449f44a102fde848669bdd9eb6b76fa-Abstract.html>
9. G. S. Babu, P. Zhao, X.-L. Li. "Deep convolutional neural network based regression approach for estimation of remaining useful life." *DASFAA 2016*, LNCS, pp. 214–228. <https://doi.org/10.1007/978-3-319-32025-0_14>
10. C. Zhang, P. Lim, A. K. Qin, K. C. Tan. "Multiobjective deep belief networks ensemble for remaining useful life estimation in prognostics." *IEEE Transactions on Neural Networks and Learning Systems* 28(10):2306–2318, 2017. <https://doi.org/10.1109/TNNLS.2016.2582798>
11. S. Zheng, K. Ristovski, A. Farahat, C. Gupta. "Long short-term memory network for remaining useful life estimation." *IEEE Int. Conf. on Prognostics and Health Management (ICPHM)*, 2017, pp. 88–95. <https://doi.org/10.1109/ICPHM.2017.7998311>
12. X. Li, Q. Ding, J.-Q. Sun. "Remaining useful life estimation in prognostics using deep convolution neural networks." *Reliability Engineering & System Safety* 172:1–11, 2018. <https://doi.org/10.1016/j.ress.2017.11.021>
13. E. Ramasso, A. Saxena. "Performance benchmarking and analysis of prognostic methods for CMAPSS datasets." *International Journal of Prognostics and Health Management* 5(2), 2014. <https://doi.org/10.36001/ijphm.2014.v5i2.2236>
14. L. Grinsztajn, E. Oyallon, G. Varoquaux. "Why do tree-based models still outperform deep learning on tabular data?" 2022, arXiv preprint. <https://arxiv.org/abs/2207.08815>
