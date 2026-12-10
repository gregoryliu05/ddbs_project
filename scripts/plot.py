"""Plot recorded measurements. Optional dependency: matplotlib."""
import json
from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

measurements = json.loads(Path('docs/results/benchmark.json').read_text())
fig, axes = plt.subplots(1, 2, figsize=(9, 4), layout='constrained')
for ax, keys, title in [
    (axes[0], ['indexed', 'scan'], 'User-history query (10 samples)'),
    (axes[1], ['batched', 'rowAtATime'], 'Insert 1,000 rows (3 samples)'),
]:
    labels = ['Indexed', 'Forced scan'] if keys[0] == 'indexed' else ['Batch', 'One row at a time']
    medians = [measurements[k]['medianMs'] for k in keys]
    lows = [m - min(measurements[k]['samplesMs']) for k, m in zip(keys, medians)]
    highs = [max(measurements[k]['samplesMs']) - m for k, m in zip(keys, medians)]
    ax.bar(labels, medians, color=['#245e91', '#9bb0c1'], width=.6, yerr=[lows, highs], capsize=4)
    ax.set_yscale('log')
    ax.set_ylabel('Elapsed time (ms, logarithmic scale)')
    ax.set_title(title, fontsize=11)
    ax.spines[['top', 'right']].set_visible(False)
    for i, value in enumerate(medians):
        ax.annotate(f'{value:.2f} ms', (i, value), xytext=(0, 12), textcoords='offset points', ha='center', fontsize=9)
    ax.margins(y=.35)
fig.supxlabel('Median with observed min–max; local Docker deployment, warm queries', fontsize=9)
fig.savefig('docs/results/query-and-load.png', dpi=180)
fig.savefig('docs/results/query-and-load.svg')

svg = Path("docs/results/query-and-load.svg")
svg.write_text("\n".join(line.rstrip() for line in svg.read_text().splitlines()) + "\n")
