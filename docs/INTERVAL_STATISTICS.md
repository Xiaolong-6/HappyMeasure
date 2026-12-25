# A/B interval statistics

With the setup pane visible, the open statistics panel sits over the editor to keep the curve and A/B markers in view. With the setup pane hidden, close the panel to see the plot underneath. Recorded stop status stays visible in Analysis. A routine Stop on an open-ended Time run is informational. Other warnings and errors remain visible, and the original warning text stays in the export.

On a trace with a recorded **Time** program, turn on **A/B cursors** and pick two readings on the same curve. Focus A or B and use the left and right arrow keys to step through adjacent readings. Choose **Stats** (the bar chart icon in a narrow pane) to inspect the interval. Use the close button to return to the plot. During acquisition, Escape on the main plot still requests Stop.

The cursor strip keeps its signed **B − A** point differences. The statistics panel orders the two sample numbers by acquisition and includes both endpoints. It uses every original measured value between them, including readings outside a zoomed or **Last N** view. New readings leave the selected indices fixed. Voltage sourcing reports current in A. Current sourcing reports voltage in V.

## Reading the results

| Field | Definition |
| --- | --- |
| Samples | Number of original readings, including A and B |
| Duration | Last elapsed time minus first elapsed time |
| Mean | Arithmetic mean with equal weight per reading |
| Std. deviation (σ) | Population standard deviation, dividing the sum of squared deviations by the sample count |
| Minimum, maximum and peak to peak | Smallest and largest readings and their difference, maximum minus minimum |
| Linear drift | Least-squares slope of measured values against their recorded elapsed times, in A/s or V/s |
| Mean rate | Number of intervals (sample count minus one) divided by duration, in samples per second |

A single reading has zero duration, deviation and peak-to-peak span. Its rate and drift are undefined. A dash indicates an unavailable result. Invalid, repeated or reversed times on the trace suppress time-based results. A recorded pause inside a selection is flagged, and wall-clock duration, mean rate and drift include that pause. A long gap alone does not establish a pause.

## Dark and light current

1. On a voltage-source Time trace, bracket a stable dark interval and choose **Set dark**.
2. Close the panel, move both cursors to a separate illuminated interval on that trace, reopen **Stats** and choose **Set light**. The two intervals may come in either order. They cannot share an endpoint or contain a recorded pause.
3. Read **Light − dark** for the signed photocurrent difference ΔI. **ΔI / dark** shows 100 × ΔI divided by the signed dark mean as a percentage. A zero dark mean or one indistinguishable from zero at the numerical precision of the readings leaves the percentage undefined. The mean uses compensated summation and the denominator check scales with mean absolute current. This bound estimates floating-point roundoff only. The panel separately flags a dark standard deviation at least as large as the absolute mean, and changes of source voltage within or between intervals. Check bias and noise before interpreting the ratio.

Each assignment stores the interval and mean. Review the sample numbers before replacing one. **Clear cursors** keeps the assignments. **Clear regions** removes them. Closing the panel preserves them while A/B remains active on that trace. Changing the target trace, hiding the plot or turning off A/B clears them. These are temporary inspection results. The original measurements and exported data stay unchanged.
