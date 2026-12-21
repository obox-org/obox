export interface ChartPreset {
  id: string;
  title: { 'zh-CN': string; 'en-US': string; 'ja-JP': string };
  tag: string;
  description: { 'zh-CN': string; 'en-US': string; 'ja-JP': string };
  code: string;
}

export const CHART_PRESETS: ChartPreset[] = [
  {
    id: 'line-confidence',
    title: {
      'zh-CN': '多序列折线与置信区间',
      'en-US': 'Multi-Series Line & Confidence Band',
      'ja-JP': '折れ線グラフと信頼区間',
    },
    tag: 'Line + Pandas',
    description: {
      'zh-CN': 'NumPy 波形合成 + Pandas 滑动均值与 ±1σ 阴影带',
      'en-US': 'NumPy signal synthesis + Pandas rolling mean and ±1σ shaded band',
      'ja-JP': 'NumPy 信号生成と Pandas 移動平均・信頼帯',
    },
    code: `import numpy as np
import pandas as pd
import matplotlib.pyplot as plt

rng = np.random.default_rng(42)
days = np.arange(1, 91)
raw_a = 100 + np.cumsum(rng.normal(0.45, 2.2, len(days)))
raw_b = 96 + np.cumsum(rng.normal(0.32, 1.8, len(days)))

df = pd.DataFrame({"Day": days, "Model_A": raw_a, "Model_B": raw_b})
roll_mean = df["Model_A"].rolling(10, min_periods=1).mean()
roll_std = df["Model_A"].rolling(10, min_periods=1).std().fillna(1.5)

fig, ax = plt.subplots(figsize=(7.6, 4.4), dpi=110)
ax.fill_between(days, roll_mean - roll_std, roll_mean + roll_std, alpha=0.22, color="#3b82f6", label="Model A ±1σ")
ax.plot(days, roll_mean, linewidth=2.4, color="#3b82f6", label="Model A (10d MA)")
ax.plot(days, df["Model_B"].rolling(10, min_periods=1).mean(), linewidth=2.2, linestyle="--", color="#10b981", label="Model B (10d MA)")
ax.scatter(days[::6], df["Model_A"].iloc[::6], s=18, alpha=0.65, color="#60a5fa", zorder=4)

ax.set_title("Rolling Trend & Confidence Band (NumPy + Pandas)", fontsize=12, fontweight="bold", pad=12)
ax.set_xlabel("Observation Day")
ax.set_ylabel("Throughput Index")
ax.grid(True, linestyle="--", alpha=0.28)
ax.legend(frameon=True, loc="upper left")
fig.tight_layout()
print(df.tail(5).to_string(index=False))
plt.show()`,
  },
  {
    id: 'grouped-bar',
    title: {
      'zh-CN': '分组柱状图与误差棒',
      'en-US': 'Grouped Bar Chart with Error Bars',
      'ja-JP': 'グループ棒グラフと誤差棒',
    },
    tag: 'Bar + DataFrame',
    description: {
      'zh-CN': 'Pandas 季度性能对比、误差棒与顶部数值标注',
      'en-US': 'Pandas quarterly benchmark comparison with error bars and labels',
      'ja-JP': 'Pandas 四半期ベンチマーク比較と誤差棒',
    },
    code: `import numpy as np
import pandas as pd
import matplotlib.pyplot as plt

df = pd.DataFrame({
    "Quarter": ["Q1", "Q2", "Q3", "Q4"],
    "Python 3.14t": [84, 92, 108, 121],
    "Rust PyO3": [112, 126, 139, 156],
    "WebAgg": [94, 105, 118, 132],
})
err = np.array([3.2, 4.1, 3.8, 4.5])

x = np.arange(len(df["Quarter"]))
w = 0.25

fig, ax = plt.subplots(figsize=(7.6, 4.4), dpi=110)
b1 = ax.bar(x - w, df["Python 3.14t"], width=w, yerr=err, capsize=3, label="Python 3.14t", color="#3b82f6")
b2 = ax.bar(x, df["Rust PyO3"], width=w, yerr=err * 0.8, capsize=3, label="Rust PyO3 (.pyd)", color="#10b981")
b3 = ax.bar(x + w, df["WebAgg"], width=w, yerr=err * 0.9, capsize=3, label="Matplotlib WebAgg", color="#f59e0b")

for bars in (b1, b2, b3):
    ax.bar_label(bars, padding=4, fontsize=8, fmt="%.0f")

ax.set_xticks(x)
ax.set_xticklabels(df["Quarter"])
ax.set_ylabel("Ops / sec (k)")
ax.set_title("Quarterly Runtime Throughput Comparison", fontsize=12, fontweight="bold", pad=12)
ax.set_ylim(0, 180)
ax.grid(axis="y", linestyle="--", alpha=0.28)
ax.legend(loc="upper left")
fig.tight_layout()
print(df.describe().round(2))
plt.show()`,
  },
  {
    id: 'scatter-regression',
    title: {
      'zh-CN': '气泡散点与回归拟合',
      'en-US': 'Bubble Scatter & Polynomial Fit',
      'ja-JP': 'バブル散布図と回帰曲線',
    },
    tag: 'Scatter + Fit',
    description: {
      'zh-CN': '连续色带映射、气泡大小编码与二阶多项式拟合曲线',
      'en-US': 'Color-mapped bubble scatter with colorbar and quadratic trendline',
      'ja-JP': 'カラーバー付き散布図と二次多項式フィッティング',
    },
    code: `import numpy as np
import matplotlib.pyplot as plt

rng = np.random.default_rng(7)
x = np.linspace(0.5, 10.0, 95)
y = 1.4 * x**1.35 + rng.normal(0, 2.8, len(x))
sizes = rng.uniform(35, 240, len(x))
colors = y / (x + 1.5)

coeffs = np.polyfit(x, y, deg=2)
x_fit = np.linspace(x.min(), x.max(), 200)
y_fit = np.polyval(coeffs, x_fit)

fig, ax = plt.subplots(figsize=(7.6, 4.4), dpi=110)
sc = ax.scatter(x, y, s=sizes, c=colors, cmap="viridis", alpha=0.82, edgecolors="#ffffff44", linewidth=0.8)
ax.plot(x_fit, y_fit, color="#f43f5e", linewidth=2.4, label=f"Fit: {coeffs[0]:.2f}x² + {coeffs[1]:.2f}x + {coeffs[2]:.2f}")

cbar = fig.colorbar(sc, ax=ax, pad=0.02)
cbar.set_label("Efficiency Ratio")

ax.set_title("Cluster Bubble Distribution & Quadratic Fit", fontsize=12, fontweight="bold", pad=12)
ax.set_xlabel("Input Complexity")
ax.set_ylabel("Measured Score")
ax.grid(True, linestyle="--", alpha=0.25)
ax.legend(loc="upper left")
fig.tight_layout()
print("Polynomial coefficients:", np.round(coeffs, 4))
plt.show()`,
  },
  {
    id: 'subplots-dashboard',
    title: {
      'zh-CN': '2×2 多子图统计仪表盘',
      'en-US': '2×2 Multi-Subplot Dashboard',
      'ja-JP': '2×2 マルチサブプロット',
    },
    tag: 'Subplots',
    description: {
      'zh-CN': '折线、直方图、箱线图与堆叠面积图组合，适合体验子图边距调节',
      'en-US': '4-panel statistical grid ideal for testing live Subplots Adjust sliders',
      'ja-JP': 'サブプロット余白調整を試せる4パネル統計ビュー',
    },
    code: `import numpy as np
import matplotlib.pyplot as plt

rng = np.random.default_rng(123)
t = np.linspace(0, 4 * np.pi, 180)

fig, axes = plt.subplots(2, 2, figsize=(7.8, 4.9), dpi=105)

# 1. Damped oscillation
axes[0, 0].plot(t, np.sin(t) * np.exp(-0.14 * t), color="#3b82f6", lw=2)
axes[0, 0].plot(t, np.cos(t) * np.exp(-0.14 * t), color="#10b981", lw=1.6, ls="--")
axes[0, 0].set_title("Damped Signals", fontsize=10)
axes[0, 0].grid(True, alpha=0.25)

# 2. Normal distribution histogram
samples = rng.normal(0, 1, 800)
axes[0, 1].hist(samples, bins=26, color="#8b5cf6", alpha=0.78, edgecolor="#ffffff30")
axes[0, 1].set_title("Gaussian Histogram", fontsize=10)
axes[0, 1].grid(True, alpha=0.25)

# 3. Boxplot comparison
groups = [rng.normal(loc, 0.8, 120) for loc in (2.0, 2.9, 3.4, 2.5)]
axes[1, 0].boxplot(groups, patch_artist=True, boxprops=dict(facecolor="#06b6d488"))
axes[1, 0].set_xticklabels(["A", "B", "C", "D"])
axes[1, 0].set_title("Group Quartiles", fontsize=10)
axes[1, 0].grid(True, alpha=0.25)

# 4. Stacked area
x = np.arange(1, 13)
s1 = rng.integers(15, 32, len(x))
s2 = rng.integers(10, 25, len(x))
s3 = rng.integers(8, 20, len(x))
axes[1, 1].stackplot(x, s1, s2, s3, labels=["CPU", "IO", "Net"], colors=["#3b82f6", "#f59e0b", "#ec4899"], alpha=0.78)
axes[1, 1].legend(loc="upper left", fontsize=7)
axes[1, 1].set_title("Stacked Resource Mix", fontsize=10)
axes[1, 1].grid(True, alpha=0.25)

fig.subplots_adjust(left=0.08, right=0.96, bottom=0.09, top=0.90, wspace=0.28, hspace=0.38)
print("Rendered 2x2 subplot matrix — use the toolbar Subplots button to tune spacing live.")
plt.show()`,
  },
  {
    id: 'correlation-heatmap',
    title: {
      'zh-CN': '相关系数热力图矩阵',
      'en-US': 'Pandas Correlation Heatmap',
      'ja-JP': '相関ヒートマップ行列',
    },
    tag: 'Heatmap',
    description: {
      'zh-CN': '使用 Pandas `.corr()` 计算 6 维特征相关性并标注单元格数值',
      'en-US': '6-feature Pandas correlation matrix with annotated cells & colorbar',
      'ja-JP': 'Pandas 相関行列とセル値アノテーション',
    },
    code: `import numpy as np
import pandas as pd
import matplotlib.pyplot as plt

rng = np.random.default_rng(2026)
base = rng.normal(0, 1, 200)
df = pd.DataFrame({
    "Latency": base + rng.normal(0, 0.3, 200),
    "CPU": 0.85 * base + rng.normal(0, 0.45, 200),
    "Memory": 0.45 * base + rng.normal(0, 0.8, 200),
    "CacheHit": -0.78 * base + rng.normal(0, 0.4, 200),
    "QPS": -0.55 * base + rng.normal(0, 0.65, 200),
    "Errors": 0.72 * base + rng.normal(0, 0.5, 200),
})
corr = df.corr()

fig, ax = plt.subplots(figsize=(6.8, 4.7), dpi=110)
im = ax.imshow(corr.values, cmap="coolwarm", vmin=-1, vmax=1)
cbar = fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
cbar.set_label("Pearson r")

labels = corr.columns.tolist()
ax.set_xticks(np.arange(len(labels)))
ax.set_yticks(np.arange(len(labels)))
ax.set_xticklabels(labels, rotation=28, ha="right")
ax.set_yticklabels(labels)

for i in range(len(labels)):
    for j in range(len(labels)):
        val = corr.values[i, j]
        txt_color = "#ffffff" if abs(val) > 0.55 else "#111827"
        ax.text(j, i, f"{val:.2f}", ha="center", va="center", fontsize=8.5, fontweight="bold", color=txt_color)

ax.set_title("Feature Correlation Matrix (Pandas .corr())", fontsize=12, fontweight="bold", pad=12)
fig.tight_layout()
print(corr.round(2))
plt.show()`,
  },
  {
    id: 'polar-radar',
    title: {
      'zh-CN': '极坐标多维雷达图',
      'en-US': 'Polar Radar Comparison',
      'ja-JP': '極座標レーダーチャート',
    },
    tag: 'Polar',
    description: {
      'zh-CN': '多维度系统指标极坐标填充雷达图对比',
      'en-US': 'Multi-axis polar radar comparison across 6 architecture dimensions',
      'ja-JP': '6軸アーキテクチャ指標のレーダー比較',
    },
    code: `import numpy as np
import matplotlib.pyplot as plt

metrics = ["Startup", "Throughput", "Memory", "Concurrency", "Plugins", "Graphics"]
n = len(metrics)
angles = np.linspace(0, 2 * np.pi, n, endpoint=False).tolist()
angles += angles[:1]

v1 = [88, 95, 84, 96, 92, 90]
v2 = [76, 79, 72, 68, 86, 82]
v1 += v1[:1]
v2 += v2[:1]

fig, ax = plt.subplots(figsize=(6.2, 4.7), dpi=110, subplot_kw={"projection": "polar"})
ax.plot(angles, v1, color="#3b82f6", linewidth=2.3, label="obox + Py3.14t")
ax.fill(angles, v1, color="#3b82f6", alpha=0.24)

ax.plot(angles, v2, color="#10b981", linewidth=2.1, linestyle="--", label="Baseline")
ax.fill(angles, v2, color="#10b981", alpha=0.18)

ax.set_xticks(angles[:-1])
ax.set_xticklabels(metrics, fontsize=9)
ax.set_ylim(0, 100)
ax.set_title("Architecture Benchmark Radar", fontsize=12, fontweight="bold", pad=16)
ax.legend(loc="upper right", bbox_to_anchor=(1.25, 1.08))
fig.tight_layout()
plt.show()`,
  },
  {
    id: 'violin-distribution',
    title: {
      'zh-CN': '小提琴分布对比图',
      'en-US': 'Violin Distribution Plot',
      'ja-JP': 'バイオリン分布プロット',
    },
    tag: 'Statistics',
    description: {
      'zh-CN': '多组实验分布密度形态、中位数与均值对比',
      'en-US': 'Kernel density distribution shapes with medians & means across cohorts',
      'ja-JP': '複数コホートの確率密度と中央値比較',
    },
    code: `import numpy as np
import matplotlib.pyplot as plt

rng = np.random.default_rng(99)
datasets = [
    rng.normal(45, 7, 250),
    np.concatenate([rng.normal(38, 4, 120), rng.normal(56, 5, 130)]),
    rng.gamma(4.5, 9.5, 250),
    rng.normal(62, 10, 250),
]

fig, ax = plt.subplots(figsize=(7.6, 4.4), dpi=110)
parts = ax.violinplot(datasets, showmeans=True, showmedians=True, widths=0.72)

palette = ["#3b82f6", "#10b981", "#f59e0b", "#ec4899"]
for body, color in zip(parts["bodies"], palette):
    body.set_facecolor(color)
    body.set_edgecolor("#ffffff55")
    body.set_alpha(0.72)

ax.set_xticks([1, 2, 3, 4])
ax.set_xticklabels(["Gaussian", "Bimodal", "Gamma Skew", "High Variance"])
ax.set_ylabel("Response Time (ms)")
ax.set_title("Latency Distribution Comparison (Violin Plot)", fontsize=12, fontweight="bold", pad=12)
ax.grid(axis="y", linestyle="--", alpha=0.28)
fig.tight_layout()
plt.show()`,
  },
  {
    id: 'surface-3d',
    title: {
      'zh-CN': '3D 曲面波峰图',
      'en-US': '3D Sinc Surface Plot',
      'ja-JP': '3D サーフェスプロット',
    },
    tag: '3D Surface',
    description: {
      'zh-CN': 'mplot3d 交互式三维曲面渲染，支持鼠标拖拽旋转与缩放',
      'en-US': 'Interactive 3D mplot3d surface — drag directly on canvas to rotate',
      'ja-JP': 'マウスドラッグで回転できる3Dサーフェス',
    },
    code: `import numpy as np
import matplotlib.pyplot as plt

x = np.linspace(-5, 5, 55)
y = np.linspace(-5, 5, 55)
X, Y = np.meshgrid(x, y)
R = np.sqrt(X**2 + Y**2) + 1e-9
Z = np.sin(R) / R

fig = plt.figure(figsize=(7.4, 4.8), dpi=105)
ax = fig.add_subplot(111, projection="3d")
surf = ax.plot_surface(X, Y, Z, cmap="plasma", edgecolor="none", alpha=0.92, antialiased=True)
fig.colorbar(surf, ax=ax, shrink=0.65, aspect=14, pad=0.08)

ax.set_title("3D Radial Sinc Surface (Drag to Orbit)", fontsize=11, fontweight="bold", pad=10)
ax.set_xlabel("X")
ax.set_ylabel("Y")
ax.set_zlabel("sin(r)/r")
fig.tight_layout()
print("3D figure ready — drag on the HTML5 canvas to rotate viewpoint.")
plt.show()`,
  },
];
