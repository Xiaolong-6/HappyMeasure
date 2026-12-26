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
3. Read **Light − dark** for the signed photocurrent difference ΔI. **ΔI / dark** shows 100 × ΔI divided by the signed dark mean as a percentage. The mean uses compensated summation. A zero or numerically indistinguishable dark mean (absolute value ≤ 4 × machine epsilon × mean absolute dark current) or a non-finite result leaves the ratio undefined. This bound estimates floating-point roundoff only. For a defined percentage, the panel flags a dark standard deviation at least as large as the absolute dark mean. It also flags changes of source voltage within or between intervals. Check bias and noise before interpreting the ratio.

Each assignment stores the interval and mean. Review the sample numbers before replacing one. **Clear cursors** keeps the assignments. **Clear regions** removes them. Closing the panel preserves them while A/B remains active on that trace. Changing the target trace, hiding the plot or turning off A/B clears them. These are temporary inspection results. The original measurements and exported data stay unchanged.

## Compare the same interval across traces

After acquisition, select a Time trace, place A and B on distinct readings, and open **Stats → Compare traces** (**Compare** at narrow widths). The reference trace appears first. The comparison uses one interval. The two dark and light assignments remain local to the original trace.

- **Signal** shows the sample count, mean, population standard deviation, peak to peak, minimum and maximum. Check the source level below the trace name before comparing different biases.
- **Timing** shows the first and last included elapsed times, duration, mean sampling rate and drift. Duration and rate use the first and last included readings on each trace, even when they fall inside the requested boundaries. With A at 2 s and B at 5 s, readings at 2.01 s and 4.99 s are included. A reading at 5.01 s is outside the window. No interpolation or alignment by sample number occurs. Zoom and Last N have no effect.
- **Selection** starts with visible, unflagged rows. **Full windows** adds all unflagged rows, including hidden ones, and clears any flagged selection. Check a flagged row individually to include it. A new backup failure requires a fresh check of the affected row. Plot visibility and cursor positions stay unchanged.
- **Review flags** identify a trace that starts late or ends early, just one reading, changes in source level within the interval, or a run or backup problem. **Check time basis** appears when either trace lacks a confirmed wall clock. **Recorded pause** can flag an event overlapping the requested window even if it falls outside the included readings. Timing uses the recorded span without subtracting pauses. A single reading has no rate or drift. A full window means the trace spans both boundaries. It does not establish uniform sampling or completeness. Check **Analysis → Time intervals** for gaps.
- **Unavailable rows** include a different source mode, non-increasing time or no samples inside the window. Empty records, traces awaiting recovery, unknown programs and sweeps are excluded.
- **Interval CSV** writes both views for all checked rows across every page. It preserves requested and actual times, one-based sample numbers, source range, SI units, warnings and status. Blank numeric fields indicate unavailable results. Formula-like text is escaped for spreadsheets. To save the original measurements separately, open **Analysis → Batch summary**, check the desired traces and choose **Readings CSV**.
