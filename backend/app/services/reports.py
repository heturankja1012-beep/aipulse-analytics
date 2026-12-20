"""Professional PDF and Excel report generation."""
from __future__ import annotations

import math
import shutil
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from ..config import REPORT_DIR

NAVY = colors.HexColor("#0F172A")
INDIGO = colors.HexColor("#4F46E5")
TEAL = colors.HexColor("#0D9488")
SLATE = colors.HexColor("#334155")
MUTED = colors.HexColor("#64748B")
LIGHT = colors.HexColor("#F1F5F9")
LIGHTER = colors.HexColor("#F8FAFC")
BORDER = colors.HexColor("#E2E8F0")
GREEN = colors.HexColor("#047857")
AMBER = colors.HexColor("#B45309")
ROSE = colors.HexColor("#BE123C")

PLOT_COLORS = {
    "indigo": "#4F46E5",
    "teal": "#0D9488",
    "navy": "#0F172A",
    "amber": "#D97706",
    "rose": "#E11D48",
    "slate": "#64748B",
    "light": "#C7D2FE",
}

CHART_DIR = REPORT_DIR / "_tmp"
CHART_DIR.mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------------------------
# Formatting helpers
# ---------------------------------------------------------------------------

def _esc(value: Any) -> str:
    return escape(str(value if value is not None else ""))


def _fmt(value: Any, digits: int = 4) -> str:
    if value is None:
        return "—"
    if isinstance(value, bool):
        return "Yes" if value else "No"
    try:
        number = float(value)
    except (TypeError, ValueError):
        return _esc(value)
    if math.isnan(number) or math.isinf(number):
        return "—"
    if digits == 0:
        return f"{number:,.0f}"
    return f"{number:,.{digits}f}"


def _pct(value: Any, digits: int = 1) -> str:
    if value is None:
        return "—"
    try:
        return f"{float(value) * 100:.{digits}f}%"
    except (TypeError, ValueError):
        return "—"


def _date(value: Any) -> str:
    if not value:
        return "—"
    text = str(value).replace("T", " ").replace("Z", " UTC")
    return text[:19] + (" UTC" if text.endswith("UTC") else "")


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%d %b %Y, %H:%M UTC")


def _metric_label(task: str, metric: str | None = None) -> str:
    if metric:
        return {"r2": "Accuracy", "accuracy": "Accuracy", "roc_auc": "ROC-AUC"}.get(metric, metric.replace("_", " ").title())
    return "R² Score" if task == "regression" else "Accuracy"


def _primary(models_item: dict, task: str) -> float | None:
    return (models_item.get("metrics") or {}).get("r2" if task == "regression" else "accuracy")


# ---------------------------------------------------------------------------
# Chart generation (matplotlib, rendered into temporary PNG files)
# ---------------------------------------------------------------------------

def _style_axes(ax):
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#CBD5E1")
    ax.spines["bottom"].set_color("#CBD5E1")
    ax.tick_params(colors="#475569", labelsize=8)
    ax.yaxis.label.set_color("#334155")
    ax.xaxis.label.set_color("#334155")
    ax.title.set_color("#0F172A")
    ax.grid(axis="y", color="#E2E8F0", linewidth=0.7, alpha=0.9)
    ax.set_axisbelow(True)


def _save(fig, path: Path) -> str:
    fig.tight_layout()
    fig.savefig(path, dpi=160, facecolor="white", bbox_inches="tight")
    plt.close(fig)
    return str(path)


def _chart_model_scores(training: dict, tmp: Path) -> str | None:
    models = training.get("models") or []
    if not models:
        return None
    task = training["task_type"]
    rows = []
    for m in models:
        test_val = _primary(m, task)
        cv_mean = (m.get("cv") or {}).get("mean")
        rows.append((m["name"], test_val if test_val is not None else 0, cv_mean if cv_mean is not None else 0))
    rows.sort(key=lambda r: r[2], reverse=True)
    labels = [r[0] for r in rows]
    y = np.arange(len(labels))
    fig, ax = plt.subplots(figsize=(7.2, max(2.6, 0.48 * len(labels) + 1.0)))
    ax.barh(y - 0.18, [r[2] for r in rows], height=0.34, color=PLOT_COLORS["indigo"], label="Cross-validation mean")
    ax.barh(y + 0.18, [r[1] for r in rows], height=0.34, color=PLOT_COLORS["teal"], label="Held-out test")
    for i, (_, test_val, cv_val) in enumerate(rows):
        ax.text(cv_val + 0.01, i - 0.18, f"{cv_val:.3f}", va="center", fontsize=7.5, color="#334155")
        ax.text(test_val + 0.01, i + 0.18, f"{test_val:.3f}", va="center", fontsize=7.5, color="#334155")
    ax.set_yticks(y)
    ax.set_yticklabels(labels)
    ax.invert_yaxis()
    ax.set_xlabel(_metric_label(task) + " score")
    ax.set_xlim(min(0, min(min(r[1] for r in rows), min(r[2] for r in rows)) - 0.05), max(1.08, max(max(r[1] for r in rows), max(r[2] for r in rows)) + 0.12))
    ax.set_title("Model comparison: cross-validation vs held-out test", fontsize=11, fontweight="bold", loc="left")
    ax.legend(frameon=False, fontsize=8, loc="lower right")
    _style_axes(ax)
    return _save(fig, tmp / "model_scores.png")


def _chart_feature_importance(training: dict, tmp: Path) -> str | None:
    rows = [r for r in (training.get("feature_importance") or []) if r.get("importance") is not None][:10]
    if not rows:
        return None
    rows = list(reversed(rows))
    labels = [str(r["feature"])[:28] for r in rows]
    values = [float(r["importance"]) for r in rows]
    fig, ax = plt.subplots(figsize=(7.2, max(2.4, 0.4 * len(rows) + 1.0)))
    colors_bar = [PLOT_COLORS["indigo"] if v >= 0 else PLOT_COLORS["rose"] for v in values]
    ax.barh(labels, values, color=colors_bar, height=0.6)
    ax.axvline(0, color="#94A3B8", linewidth=0.8)
    ax.set_xlabel("Drop in score when the feature is shuffled")
    ax.set_title("Feature importance (permutation importance on test data)", fontsize=11, fontweight="bold", loc="left")
    for i, v in enumerate(values):
        ax.text(v + (0.002 if v >= 0 else -0.002), i, f"{v:.4f}", va="center", ha="left" if v >= 0 else "right", fontsize=7.5, color="#334155")
    _style_axes(ax)
    ax.grid(axis="y", visible=False)
    ax.grid(axis="x", color="#E2E8F0", linewidth=0.7)
    return _save(fig, tmp / "feature_importance.png")


def _chart_actual_vs_predicted(training: dict, tmp: Path) -> str | None:
    rows = (training.get("charts") or {}).get("actual_vs_predicted") or []
    if not rows:
        return None
    actual = np.array([float(r["actual"]) for r in rows if r.get("actual") is not None and r.get("predicted") is not None])
    predicted = np.array([float(r["predicted"]) for r in rows if r.get("actual") is not None and r.get("predicted") is not None])
    if len(actual) == 0:
        return None
    fig, ax = plt.subplots(figsize=(6.6, 4.0))
    ax.scatter(actual, predicted, s=22, alpha=0.65, color=PLOT_COLORS["indigo"], edgecolors="white", linewidths=0.4)
    lo = float(min(actual.min(), predicted.min()))
    hi = float(max(actual.max(), predicted.max()))
    pad = (hi - lo) * 0.05 or 1.0
    ax.plot([lo - pad, hi + pad], [lo - pad, hi + pad], color=PLOT_COLORS["rose"], linestyle="--", linewidth=1.3, label="Perfect prediction")
    ax.set_xlabel("Actual value")
    ax.set_ylabel("Predicted value")
    ax.set_title("Actual vs predicted (held-out test set)", fontsize=11, fontweight="bold", loc="left")
    ax.legend(frameon=False, fontsize=8)
    _style_axes(ax)
    ax.grid(axis="x", color="#E2E8F0", linewidth=0.7)
    return _save(fig, tmp / "actual_vs_predicted.png")


def _chart_confusion(training: dict, tmp: Path) -> str | None:
    cm = (training.get("charts") or {}).get("confusion_matrix") or {}
    matrix = cm.get("matrix") or []
    labels = cm.get("labels") or []
    if not matrix:
        return None
    arr = np.array(matrix, dtype=float)
    size = max(3.4, min(6.0, 0.6 * len(labels) + 2.0))
    fig, ax = plt.subplots(figsize=(size + 0.8, size))
    im = ax.imshow(arr, cmap="Blues")
    ax.set_xticks(range(len(labels)))
    ax.set_yticks(range(len(labels)))
    ax.set_xticklabels([str(l)[:14] for l in labels], rotation=30, ha="right", fontsize=8)
    ax.set_yticklabels([str(l)[:14] for l in labels], fontsize=8)
    ax.set_xlabel("Predicted class")
    ax.set_ylabel("Actual class")
    ax.set_title("Confusion matrix (held-out test set)", fontsize=11, fontweight="bold", loc="left")
    threshold = arr.max() / 2 if arr.size else 0
    for i in range(arr.shape[0]):
        for j in range(arr.shape[1]):
            ax.text(j, i, f"{int(arr[i, j])}", ha="center", va="center", fontsize=9, color="white" if arr[i, j] > threshold else "#0F172A")
    fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
    ax.spines[:].set_visible(False)
    return _save(fig, tmp / "confusion_matrix.png")


def _chart_roc(training: dict, tmp: Path) -> str | None:
    roc = (training.get("charts") or {}).get("roc")
    if not roc or not roc.get("fpr"):
        return None
    fig, ax = plt.subplots(figsize=(5.6, 3.8))
    ax.plot(roc["fpr"], roc["tpr"], color=PLOT_COLORS["indigo"], linewidth=2.2, label=f"ROC curve (AUC = {_fmt(roc.get('auc'), 3)})")
    ax.plot([0, 1], [0, 1], color="#94A3B8", linestyle="--", linewidth=1, label="Random guess")
    ax.set_xlabel("False positive rate")
    ax.set_ylabel("True positive rate")
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1.02)
    ax.set_title("ROC curve (held-out test set)", fontsize=11, fontweight="bold", loc="left")
    ax.legend(frameon=False, fontsize=8, loc="lower right")
    _style_axes(ax)
    ax.grid(axis="x", color="#E2E8F0", linewidth=0.7)
    return _save(fig, tmp / "roc.png")


def _chart_distribution(training: dict, tmp: Path) -> str | None:
    dist = (training.get("charts") or {}).get("distribution") or {}
    labels = dist.get("labels") or []
    if not labels:
        return None
    actual = dist.get("actual") or []
    predicted = dist.get("predicted") or []
    x = np.arange(len(labels))
    width = 0.38
    fig, ax = plt.subplots(figsize=(7.2, 3.4))
    ax.bar(x - width / 2, actual, width, color=PLOT_COLORS["navy"], label="Actual")
    ax.bar(x + width / 2, predicted, width, color=PLOT_COLORS["teal"], label="Predicted")
    ax.set_xticks(x)
    ax.set_xticklabels([str(l)[:18] for l in labels], rotation=25 if len(labels) > 5 else 0, ha="right" if len(labels) > 5 else "center", fontsize=7.5)
    ax.set_ylabel("Count")
    ax.set_title("Actual vs predicted distribution (test set)", fontsize=11, fontweight="bold", loc="left")
    ax.legend(frameon=False, fontsize=8)
    _style_axes(ax)
    return _save(fig, tmp / "distribution.png")


def _chart_time_series(training: dict, tmp: Path) -> str | None:
    rows = (training.get("charts") or {}).get("time_series") or []
    if not rows:
        return None
    labels = [str(r.get("time", ""))[:16] for r in rows]
    actual = [r.get("actual") for r in rows]
    predicted = [r.get("predicted") for r in rows]
    try:
        actual_num = [float(v) for v in actual]
        pred_num = [float(v) for v in predicted]
    except (TypeError, ValueError):
        return None
    x = np.arange(len(rows))
    fig, ax = plt.subplots(figsize=(7.4, 3.3))
    ax.plot(x, actual_num, color=PLOT_COLORS["navy"], linewidth=1.5, label="Actual")
    ax.plot(x, pred_num, color=PLOT_COLORS["teal"], linewidth=1.5, linestyle="--", label="Predicted")
    step = max(1, len(x) // 7)
    ax.set_xticks(x[::step])
    ax.set_xticklabels([labels[i][:10] for i in range(0, len(labels), step)][: len(x[::step])], fontsize=7.5)
    ax.set_ylabel(training.get("target_column", "Target"))
    ax.set_title("Time-series forecast compared with actual values", fontsize=11, fontweight="bold", loc="left")
    ax.legend(frameon=False, fontsize=8)
    _style_axes(ax)
    return _save(fig, tmp / "time_series.png")


# ---------------------------------------------------------------------------
# PDF building blocks
# ---------------------------------------------------------------------------

def _styles() -> dict[str, ParagraphStyle]:
    base = getSampleStyleSheet()
    return {
        "brand": ParagraphStyle("Brand", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=9, textColor=INDIGO, leading=12, spaceAfter=14),
        "title": ParagraphStyle("TitleX", parent=base["Title"], fontName="Helvetica-Bold", fontSize=27, leading=32, textColor=NAVY, alignment=TA_LEFT, spaceAfter=10),
        "subtitle": ParagraphStyle("SubtitleX", parent=base["Normal"], fontName="Helvetica", fontSize=11.5, leading=17, textColor=SLATE, spaceAfter=18),
        "h1": ParagraphStyle("H1X", parent=base["Heading1"], fontName="Helvetica-Bold", fontSize=15, leading=19, textColor=NAVY, spaceBefore=8, spaceAfter=9),
        "h2": ParagraphStyle("H2X", parent=base["Heading2"], fontName="Helvetica-Bold", fontSize=10.8, leading=14, textColor=INDIGO, spaceBefore=8, spaceAfter=5),
        "body": ParagraphStyle("BodyX", parent=base["BodyText"], fontName="Helvetica", fontSize=9.3, leading=14.2, textColor=SLATE, spaceAfter=6),
        "small": ParagraphStyle("SmallX", parent=base["Normal"], fontName="Helvetica", fontSize=7.8, leading=11, textColor=MUTED, spaceAfter=4),
        "cell": ParagraphStyle("CellX", parent=base["Normal"], fontName="Helvetica", fontSize=8, leading=10.5, textColor=SLATE),
        "cell_bold": ParagraphStyle("CellBoldX", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=8, leading=10.5, textColor=NAVY),
        "cell_head": ParagraphStyle("CellHeadX", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=7.8, leading=10, textColor=colors.white),
        "callout": ParagraphStyle("CalloutX", parent=base["Normal"], fontName="Helvetica", fontSize=9.2, leading=14, textColor=NAVY),
        "kpi_num": ParagraphStyle("KpiNum", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=19, leading=22, textColor=NAVY, alignment=TA_CENTER),
        "kpi_label": ParagraphStyle("KpiLabel", parent=base["Normal"], fontName="Helvetica", fontSize=7.5, leading=10, textColor=MUTED, alignment=TA_CENTER),
        "center": ParagraphStyle("CenterX", parent=base["Normal"], fontName="Helvetica", fontSize=9, leading=13, textColor=SLATE, alignment=TA_CENTER),
    }


def _p(text: Any, style: ParagraphStyle) -> Paragraph:
    return Paragraph(text if isinstance(text, str) else _esc(text), style)


def _table(data: list[list[Any]], widths: list[float], header: bool = True, align_right_from: int | None = None, zebra: bool = True) -> Table:
    table = Table(data, colWidths=widths, repeatRows=1 if header else 0)
    commands = [
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, BORDER),
    ]
    if header:
        commands += [
            ("BACKGROUND", (0, 0), (-1, 0), NAVY),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, 0), 8),
        ]
    if zebra:
        for i in range(1 if header else 0, len(data)):
            if i % 2 == 0:
                commands.append(("BACKGROUND", (0, i), (-1, i), LIGHTER))
    if align_right_from is not None:
        commands.append(("ALIGN", (align_right_from, 0 if not header else 1), (-1, -1), "RIGHT"))
    table.setStyle(TableStyle(commands))
    return table


def _callout(text: str, styles: dict, background: colors.Color = LIGHT, border: colors.Color = INDIGO) -> Table:
    box = Table([[Paragraph(text, styles["callout"])]], colWidths=[A4[0] - 80])
    box.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), background),
                ("LINEBEFORE", (0, 0), (0, -1), 3, border),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
                ("TOPPADDING", (0, 0), (-1, -1), 10),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
            ]
        )
    )
    return box


def _kpi_row(items: list[tuple[str, str]], styles: dict) -> Table:
    cells_num = [Paragraph(_esc(v), styles["kpi_num"]) for _, v in items]
    cells_lab = [Paragraph(_esc(l), styles["kpi_label"]) for l, _ in items]
    table = Table([cells_num, cells_lab], colWidths=[(A4[0] - 80) / len(items)] * len(items))
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), LIGHTER),
                ("BOX", (0, 0), (-1, -1), 0.5, BORDER),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, BORDER),
                ("TOPPADDING", (0, 0), (-1, 0), 11),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 1),
                ("TOPPADDING", (0, 1), (-1, 1), 1),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 10),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ]
        )
    )
    return table


def _add_chart(story: list, path: str | None, caption: str, styles: dict, max_width: float = 500, max_height: float = 300) -> None:
    if not path or not Path(path).exists():
        return
    try:
        import io

        from PIL import Image as PILImage
        from reportlab.lib.utils import ImageReader

        # Load the PNG fully into memory. The temporary chart file is deleted after the
        # story is built, and ReportLab's Image(path) cannot open Windows backslash paths.
        data = Path(path).read_bytes()
        w, h = PILImage.open(io.BytesIO(data)).size
        ratio = min(max_width / w, max_height / h, 1.0)
        img = Image(ImageReader(io.BytesIO(data)), width=w * ratio, height=h * ratio)
        img.hAlign = "CENTER"
        story.append(KeepTogetherWithCaption(img, _p(caption, styles["small"])))
    except Exception:
        story.append(_p(f"[Chart: {caption}]", styles["small"]))


class KeepTogetherWithCaption(Table):
    """A chart with its caption kept on the same page."""

    def __init__(self, flowable, caption):
        super().__init__([[flowable], [caption]], colWidths=[A4[0] - 80])
        self.setStyle(TableStyle([("ALIGN", (0, 0), (-1, -1), "CENTER"), ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))


def _page_decor(canvas, doc):
    canvas.saveState()
    width, height = A4
    if doc.page == 1:
        canvas.setFillColor(INDIGO)
        canvas.rect(0, height - 14, width, 14, stroke=0, fill=1)
        canvas.setFillColor(TEAL)
        canvas.rect(0, height - 14, 180, 14, stroke=0, fill=1)
    else:
        canvas.setStrokeColor(BORDER)
        canvas.setLineWidth(0.6)
        canvas.line(40, height - 46, width - 40, height - 46)
        canvas.setFont("Helvetica-Bold", 8)
        canvas.setFillColor(INDIGO)
        canvas.drawString(40, height - 38, "AIPulse Analytics")
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(MUTED)
        canvas.drawRightString(width - 40, height - 38, doc.title if hasattr(doc, "title") else "AI Prediction Report")
    canvas.setStrokeColor(BORDER)
    canvas.line(40, 42, width - 40, 42)
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(MUTED)
    canvas.drawString(40, 30, "Generated by AIPulse Analytics · Machine learning results are estimates, not guarantees.")
    canvas.drawRightString(width - 40, 30, f"Page {doc.page}")
    canvas.restoreState()


def _styled_doc(path: str, title: str) -> SimpleDocTemplate:
    doc = SimpleDocTemplate(
        path,
        pagesize=A4,
        leftMargin=40,
        rightMargin=40,
        topMargin=58,
        bottomMargin=58,
        title=title,
        author="AIPulse Analytics",
        subject="AI prediction and model evaluation report",
    )
    return doc


# ---------------------------------------------------------------------------
# Training report content
# ---------------------------------------------------------------------------

def _cover(training: dict, styles: dict, report_title: str, user_name: str, extra_label: str | None = None) -> list:
    story: list = []
    story.append(Spacer(1, 46))
    story.append(_p("AIPULSE ANALYTICS  /  MACHINE LEARNING REPORT", styles["brand"]))
    story.append(_p(report_title, styles["title"]))
    story.append(
        _p(
            f"A complete record of model training, evaluation, explainability and recommendations for "
            f"<b>{_esc(training.get('name', 'Untitled run'))}</b>.",
            styles["subtitle"],
        )
    )
    summary = training.get("metrics_summary") or {}
    task = training.get("task_type", "regression")
    if task == "regression":
        kpis = [
            ("Selected model", str(summary.get("best_model_name", "—"))),
            ("Test R²", _fmt(summary.get("best_metrics", {}).get("r2"), 3)),
            ("RMSE", _fmt(summary.get("best_metrics", {}).get("rmse"), 4)),
            ("CV R²", _fmt(summary.get("best_cv_mean"), 3)),
        ]
    else:
        kpis = [
            ("Selected model", str(summary.get("best_model_name", "—"))),
            ("Test accuracy", _pct(summary.get("best_metrics", {}).get("accuracy"))),
            ("F1-score", _fmt(summary.get("best_metrics", {}).get("f1"), 3)),
            ("ROC-AUC", _fmt(summary.get("best_metrics", {}).get("roc_auc"), 3)),
        ]
    story.append(_kpi_row(kpis, styles))
    story.append(Spacer(1, 22))
    dataset = training.get("dataset") or {}
    meta_rows = [
        [_p("Report", styles["cell_bold"]), _p(report_title, styles["cell"]), _p("Generated", styles["cell_bold"]), _p(_now(), styles["cell"])],
        [_p("Prepared for", styles["cell_bold"]), _p(user_name or "—", styles["cell"]), _p("Training run ID", styles["cell_bold"]), _p(training.get("id", "—"), styles["cell"])],
        [_p("Dataset", styles["cell_bold"]), _p(dataset.get("name", "—"), styles["cell"]), _p("Target column", styles["cell_bold"]), _p(training.get("target_column", "—"), styles["cell"])],
        [_p("Task", styles["cell_bold"]), _p("Regression" if task == "regression" else "Classification", styles["cell"]), _p("Trained", styles["cell_bold"]), _p(_date(training.get("completed_at")), styles["cell"])],
    ]
    if extra_label:
        meta_rows.append([_p("Linked record", styles["cell_bold"]), _p(extra_label, styles["cell"]), _p("Tournament", styles["cell_bold"]), _p(f"{summary.get('model_count', len(training.get('models') or []))} models compared", styles["cell"])])
    meta = Table(meta_rows, colWidths=[72, 188, 78, 182])
    meta.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), LIGHTER),
                ("BOX", (0, 0), (-1, -1), 0.5, BORDER),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(meta)
    story.append(Spacer(1, 20))
    story.append(
        _callout(
            "<b>How to read this report.</b> The held-out test set is not used to tune or choose models. "
            "Cross-validation (CV) guides model selection, and test metrics estimate performance on new records. "
            "No model can promise 100% accuracy.",
            styles,
        )
    )
    story.append(PageBreak())
    return story


def _training_sections(training: dict, profile: dict | None, predictions: list[dict], styles: dict) -> list:
    story: list = []
    task = training.get("task_type", "regression")
    summary = training.get("metrics_summary") or {}
    dataset = training.get("dataset") or {}
    pre = training.get("preprocessing") or {}
    models = training.get("models") or []
    best = next((m for m in models if m.get("is_best")), models[0] if models else {})

    # 1 & 2 Dataset overview
    story.append(_p("1. Project and dataset overview", styles["h1"]))
    story.append(
        _p(
            f"<b>Project:</b> {_esc(training.get('name'))}. <b>Goal:</b> predict <b>{_esc(training.get('target_column'))}</b> using "
            f"{len(training.get('feature_columns') or [])} input feature(s). This is a {_esc(task)} task. "
            f"The model was trained on <b>{_esc(dataset.get('name', 'dataset'))}</b>.",
            styles["body"],
        )
    )
    if profile:
        overview_rows = [
            ["Dataset metric", "Value", "Dataset metric", "Value"],
            ["Rows (original / cleaned)", f"{profile.get('rows', 0):,} / {pre.get('rows_used', 0):,}", "Columns", f"{profile.get('columns_count', 0):,}"],
            ["Numeric columns", str(profile.get("numeric_columns", 0)), "Categorical columns", str(profile.get("categorical_columns", 0))],
            ["Missing cells", f"{profile.get('missing_cells', 0):,} ({profile.get('missing_pct', 0)}%)", "Duplicate rows", f"{profile.get('duplicate_rows', 0):,}"],
            ["Quality score", f"{(profile.get('quality') or {}).get('score', dataset.get('quality_score', '—'))} / 100 (grade {(profile.get('quality') or {}).get('grade', '—')})", "Training / test rows", f"{pre.get('train_rows', 0):,} / {pre.get('test_rows', 0):,}"],
        ]
        widths = [92, 166, 94, 168]
        table_data = [[Paragraph(str(c), styles["cell_head"]) for c in overview_rows[0]]]
        for row in overview_rows[1:]:
            table_data.append([Paragraph(_esc(c), styles["cell_bold"] if i % 2 == 0 else styles["cell"]) for i, c in enumerate(row)])
        story.append(_table(table_data, widths, header=True))

        cols = profile.get("columns") or []
        if cols:
            story.append(Spacer(1, 8))
            story.append(_p("Column profile", styles["h2"]))
            preview_rows = [["Column", "Type", "Missing", "Unique", "Range / top values"]]
            for col in cols[:14]:
                if col["kind"] == "numeric":
                    detail = f"{_fmt(col.get('min'), 2)} to {_fmt(col.get('max'), 2)} · mean {_fmt(col.get('mean'), 2)}"
                else:
                    tops = ", ".join(f"{t['value']} ({t['count']})" for t in (col.get("top_values") or [])[:3])
                    detail = tops or "—"
                preview_rows.append([col["name"], col["kind"], f"{col['missing_pct']}%", str(col["unique"]), detail])
            table_data = [[Paragraph(_esc(c), styles["cell_head"]) for c in preview_rows[0]]]
            for row in preview_rows[1:]:
                table_data.append([Paragraph(_esc(c), styles["cell"]) for c in row])
            story.append(_table(table_data, [95, 55, 45, 42, 283], header=True))
            if len(cols) > 14:
                story.append(_p(f"Showing 14 of {len(cols)} columns.", styles["small"]))

    # 3 Preprocessing
    story.append(_p("2. Data cleaning and preprocessing", styles["h1"]))
    steps = [
        ["Step", "What was done"],
        ["Cleaning", f"Removed {pre.get('duplicates_removed', 0):,} duplicate rows. Rows used after cleaning: {pre.get('rows_used', 0):,}."],
        ["Missing values", pre.get("imputation", "Missing values were handled inside each model pipeline.")],
        ["Dropped columns", ", ".join(pre.get("columns_dropped") or []) or "None"],
        ["Excluded from features", "; ".join(f"{e['column']} ({e['reason']})" for e in (pre.get("excluded_columns") or [])) or "None"],
        ["Numeric features", ", ".join(pre.get("features_numeric") or []) or "None"],
        ["Categorical features", ", ".join(pre.get("features_categorical") or []) or "None"],
        ["Train / test split", pre.get("split", "80/20 train/test split.")],
        ["Leakage control", "Imputation, scaling and one-hot encoding are fitted on the training split only. The test split is held out."],
        ["Hyperparameter tuning", pre.get("tuning", "—")],
        ["Model selection rule", pre.get("selection_rule", "Highest mean cross-validation score.")],
    ]
    table_data = [[Paragraph(_esc(c), styles["cell_head"]) for c in steps[0]]]
    for row in steps[1:]:
        table_data.append([Paragraph(_esc(row[0]), styles["cell_bold"]), Paragraph(_esc(row[1]), styles["cell"])])
    story.append(_table(table_data, [112, 408], header=True))
    if pre.get("skipped_models"):
        story.append(Spacer(1, 5))
        story.append(_p("Skipped models: " + _esc("; ".join(pre["skipped_models"])), styles["small"]))

    # 4 Algorithms
    story.append(_p("3. Algorithms used", styles["h1"]))
    story.append(
        _p(
            f"{len(models)} algorithm(s) were trained and compared for this {_esc(task)} task. "
            "Each model uses the same preprocessing pipeline so the comparison is fair.",
            styles["body"],
        )
    )
    algo_rows = [["Algorithm", "Tuned", "Selected hyperparameters", "Role"]]
    for m in models:
        tuned = bool(m.get("params"))
        params = ", ".join(f"{k}={v}" for k, v in (m.get("params") or {}).items())
        algo_rows.append([m["name"], "Yes" if tuned else "Default", params[:78] or "Default settings", "Selected (best CV)" if m.get("is_best") else "Compared"])
    table_data = [[Paragraph(_esc(c), styles["cell_head"]) for c in algo_rows[0]]]
    for row in algo_rows[1:]:
        table_data.append([Paragraph(_esc(c), styles["cell"]) for c in row])
    story.append(_table(table_data, [98, 42, 250, 130], header=True))

    # 5 Best model / results
    story.append(_p("4. Model training results and best model", styles["h1"]))
    story.append(_callout("<b>Why this model was selected.</b> " + _esc(training.get("explanation", "")), styles))
    story.append(Spacer(1, 10))
    best_metrics = best.get("metrics") or {}
    train_metrics = best.get("train_metrics") or {}
    if task == "regression":
        rows = [
            ["Metric", "Test score", "Train score", "Meaning"],
            ["MAE", _fmt(best_metrics.get("mae")), _fmt(train_metrics.get("mae")), "Average absolute error in target units. Lower is better."],
            ["MSE", _fmt(best_metrics.get("mse")), _fmt(train_metrics.get("mse")), "Mean squared error. Penalises large errors."],
            ["RMSE", _fmt(best_metrics.get("rmse")), _fmt(train_metrics.get("rmse")), "Error in target units. Lower is better."],
            ["R² Score", _fmt(best_metrics.get("r2")), _fmt(train_metrics.get("r2")), "Share of target variation explained. 1.0 is perfect; 0 is no better than the mean."],
            ["MAPE (%)", _fmt(best_metrics.get("mape"), 2), _fmt(train_metrics.get("mape"), 2), "Average percentage error. Useful when the target is positive."],
            ["CV R² (mean ± std)", f"{_fmt((best.get('cv') or {}).get('mean'))} ± {_fmt((best.get('cv') or {}).get('std'))}", "—", f"{pre.get('cv_folds', '—')}-fold cross-validation on the training split."],
        ]
    else:
        rows = [
            ["Metric", "Test score", "Train score", "Meaning"],
            ["Accuracy", _pct(best_metrics.get("accuracy"), 2), _pct(train_metrics.get("accuracy"), 2), "Share of all predictions that are correct."],
            ["Precision (weighted)", _pct(best_metrics.get("precision"), 2), _pct(train_metrics.get("precision"), 2), "When the model predicts a class, how often it is right."],
            ["Recall (weighted)", _pct(best_metrics.get("recall"), 2), _pct(train_metrics.get("recall"), 2), "How much of each real class the model finds."],
            ["F1-score (weighted)", _fmt(best_metrics.get("f1")), _fmt(train_metrics.get("f1")), "Balance of precision and recall."],
            ["ROC-AUC", _fmt(best_metrics.get("roc_auc")), _fmt(train_metrics.get("roc_auc")), "Ability to rank positive cases above negative ones. 0.5 is random; 1.0 is perfect."],
            ["CV score (mean ± std)", f"{_fmt((best.get('cv') or {}).get('mean'))} ± {_fmt((best.get('cv') or {}).get('std'))}", "—", f"{pre.get('cv_folds', '—')}-fold cross-validation on the training split ({_esc((best.get('cv') or {}).get('scoring', '—'))})."],
        ]
    table_data = [[Paragraph(_esc(c), styles["cell_head"]) for c in rows[0]]]
    for row in rows[1:]:
        table_data.append([Paragraph(_esc(row[0]), styles["cell_bold"]), Paragraph(_esc(row[1]), styles["cell"]), Paragraph(_esc(row[2]), styles["cell"]), Paragraph(_esc(row[3]), styles["cell"])])
    story.append(_table(table_data, [100, 70, 65, 285], header=True))

    # 6 Comparison
    story.append(_p("5. Model comparison", styles["h1"]))
    story.append(_p("The table shows held-out test scores next to cross-validation scores and training scores. A large train–test gap is a warning sign for overfitting.", styles["body"]))
    comp_header = ["Model", "Test " + ("R²" if task == "regression" else "Acc"), "CV mean", "CV std", "Train " + ("R²" if task == "regression" else "Acc")]
    if task == "regression":
        comp_header += ["MAE", "RMSE"]
    else:
        comp_header += ["Precision", "Recall", "F1", "ROC-AUC"]
    comp_rows = [comp_header]
    ordered = sorted(models, key=lambda m: (m.get("cv") or {}).get("mean") if (m.get("cv") or {}).get("mean") is not None else -999, reverse=True)
    for m in ordered:
        met = m.get("metrics") or {}
        tr = m.get("train_metrics") or {}
        cv = m.get("cv") or {}
        label = m["name"] + (" ★" if m.get("is_best") else "")
        row = [label, _pct(met.get("accuracy"), 1) if task == "classification" else _fmt(met.get("r2"), 4), _fmt(cv.get("mean"), 4), _fmt(cv.get("std"), 4), _pct(tr.get("accuracy"), 1) if task == "classification" else _fmt(tr.get("r2"), 4)]
        if task == "regression":
            row += [_fmt(met.get("mae"), 3), _fmt(met.get("rmse"), 3)]
        else:
            row += [_fmt(met.get("precision"), 3), _fmt(met.get("recall"), 3), _fmt(met.get("f1"), 3), _fmt(met.get("roc_auc"), 3)]
        comp_rows.append(row)
    if task == "regression":
        widths = [125, 58, 55, 50, 62, 55, 55]
    else:
        widths = [112, 50, 50, 44, 50, 46, 44, 44, 48]
    table_data = [[Paragraph(_esc(c), styles["cell_head"]) for c in comp_rows[0]]]
    for row in comp_rows[1:]:
        table_data.append([Paragraph(_esc(c), styles["cell"]) for c in row])
    story.append(_table(table_data, widths, header=True, align_right_from=1))
    story.append(_p("★ Selected model. CV = cross-validation on the training split. Test = held-out test split.", styles["small"]))

    # 7 Confusion matrix or prediction intervals
    if task == "classification":
        story.append(_p("6. Detailed classification results", styles["h1"]))
        cm = (training.get("charts") or {}).get("confusion_matrix") or {}
        labels = cm.get("labels") or []
        matrix = cm.get("matrix") or []
        if matrix:
            cm_rows = [["Actual ↓ / Predicted →"] + [str(l)[:16] for l in labels]]
            for label, row in zip(labels, matrix):
                cm_rows.append([str(label)[:18]] + [str(v) for v in row])
            w0 = 135
            rest = (520 - w0) / max(1, len(labels))
            table_data = [[Paragraph(_esc(c), styles["cell_head"]) for c in cm_rows[0]]]
            for row in cm_rows[1:]:
                table_data.append([Paragraph(_esc(c), styles["cell_bold"] if i == 0 else styles["cell"]) for i, c in enumerate(row)])
            story.append(_table(table_data, [w0] + [rest] * len(labels), header=True))
            story.append(_p("Rows are the real classes; columns are the model's predictions. Correct predictions lie on the diagonal.", styles["small"]))
    else:
        story.append(_p("6. Prediction uncertainty", styles["h1"]))
        rstd = summary.get("residual_std")
        if rstd is not None:
            story.append(
                _p(
                    f"Each single regression prediction includes an approximate <b>95% prediction interval</b> of "
                    f"<b>± {_fmt(1.96 * float(rstd), 4)}</b> {_esc(training.get('target_column'))} units. This is based on the spread of "
                    f"errors on the held-out test set (residual standard deviation {_fmt(rstd, 4)}). Intervals assume new data "
                    "resembles the test data. They are not hard guarantees.",
                    styles["body"],
                )
            )
        else:
            story.append(_p("An uncertainty interval was not available for this run.", styles["body"]))

    # 8 Visualisations
    story.append(PageBreak())
    story.append(_p("7. Charts and visualizations", styles["h1"]))
    tmp = Path(tempfile.mkdtemp(prefix="aipulse_report_", dir=str(CHART_DIR)))
    try:
        _add_chart(story, _chart_model_scores(training, tmp), "Figure 1. Cross-validation and held-out test scores for every trained model.", styles)
        _add_chart(story, _chart_feature_importance(training, tmp), "Figure 2. Permutation importance: how much the score drops when a feature is shuffled.", styles)
        if task == "regression":
            _add_chart(story, _chart_actual_vs_predicted(training, tmp), "Figure 3. Actual vs predicted values on the held-out test set. Points near the dashed line are accurate.", styles)
            _add_chart(story, _chart_time_series(training, tmp), "Figure 4. Time-ordered actual and predicted values (when a time column is available).", styles)
        else:
            _add_chart(story, _chart_confusion(training, tmp), "Figure 3. Confusion matrix on the held-out test set.", styles, max_width=380, max_height=330)
            _add_chart(story, _chart_roc(training, tmp), "Figure 4. ROC curve for the positive class (binary classification only).", styles, max_width=420, max_height=280)
        _add_chart(story, _chart_distribution(training, tmp), "Figure 5. Distribution of actual and predicted values on the test set.", styles)

        # Generated predictions section
        story.append(_p("8. Generated predictions", styles["h1"]))
        if predictions:
            for idx, pred in enumerate(predictions[:5], start=1):
                story.append(_p_prediction_summary(pred, styles, heading=f"Prediction {idx} · {_date(pred.get('created_at'))}", compact=True))
            if len(predictions) > 5:
                story.append(_p(f"Showing 5 of {len(predictions)} linked predictions. Open a prediction report or the Excel export for full rows.", styles["small"]))
        else:
            story.append(_p("No prediction was linked to this training run when the report was generated. Use the Predict page to create predictions and include them in a later report.", styles["body"]))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    # 9 Feature importance and explainability
    story.append(_p("9. Feature importance and explanations", styles["h1"]))
    importance = [r for r in (training.get("feature_importance") or []) if r.get("importance") is not None]
    if importance:
        imp_rows = [["Rank", "Feature", "Importance (score drop)", "Plain-language reading"]]
        for i, r in enumerate(importance[:12], start=1):
            val = float(r["importance"])
            reading = (
                f"Shuffling {r['feature']} lowers the test score by about {val:.4f} on average."
                if val > 0
                else f"Shuffling {r['feature']} does not lower the test score (difference {val:.4f}); it may add noise."
            )
            imp_rows.append([str(i), r["feature"], _fmt(val, 4), reading])
        table_data = [[Paragraph(_esc(c), styles["cell_head"]) for c in imp_rows[0]]]
        for row in imp_rows[1:]:
            table_data.append([Paragraph(_esc(c), styles["cell"]) for c in row])
        story.append(_table(table_data, [35, 120, 110, 255], header=True))
        top = [r["feature"] for r in importance[:3] if float(r["importance"]) > 0]
        if top:
            story.append(_p(f"<b>In simple words:</b> the model relies most on {_esc(', '.join(top))}. These inputs changed the score the most when they were shuffled on test data. Importance shows what the model uses, not what causes the outcome.", styles["body"]))
        story.append(_p("Local explanations on the Predict page use a model-agnostic perturbation method (LIME-style). For one record, each feature is replaced by a typical training value and the change in the prediction is measured. The sum of contributions is approximate because features can interact.", styles["small"]))
    else:
        story.append(_p("Feature importance could not be computed for this run.", styles["body"]))

    # 10 Limitations and recommendations
    story.append(_p("10. Limitations and recommendations", styles["h1"]))
    story.append(_p("Limitations", styles["h2"]))
    for item in training.get("limitations") or []:
        story.append(_p("• " + _esc(item), styles["body"]))
    story.append(_p("Recommendations", styles["h2"]))
    for item in training.get("recommendations") or []:
        story.append(_p("• " + _esc(item), styles["body"]))

    # 11 Conclusion
    story.append(_p("11. Final conclusion", styles["h1"]))
    metric_name = "R²" if task == "regression" else "accuracy"
    conclusion = (
        f"<b>{_esc(best.get('name', 'The selected model'))}</b> is the recommended model for predicting "
        f"<b>{_esc(training.get('target_column'))}</b> from this dataset. It achieved a held-out test {metric_name} of "
        f"<b>{_fmt(summary.get('best_test_score'), 4)}</b> and a mean cross-validation {metric_name} of "
        f"<b>{_fmt(summary.get('best_cv_mean'), 4)}</b> across {summary.get('model_count', len(models))} compared model(s). "
        "Use the test metrics as the realistic estimate of performance on new records and check drift regularly. "
        "Retrain when the data changes or when accuracy falls below your requirements."
    )
    story.append(_callout(conclusion, styles, background=colors.HexColor("#ECFDF5"), border=GREEN))
    story.append(Spacer(1, 16))
    story.append(_p("Report prepared automatically by AIPulse Analytics. Figures are rounded for readability. Detailed values are available in the Excel export and the application.", styles["small"]))
    return story


def generate_training_pdf(training: dict, profile: dict | None, predictions: list[dict], output_path: str, user_name: str, report_title: str = "Model Training & Evaluation Report") -> str:
    styles = _styles()
    story = _cover(training, styles, report_title, user_name)
    story += _training_sections(training, profile, predictions, styles)
    doc = _styled_doc(output_path, report_title)
    doc.build(story, onFirstPage=_page_decor, onLaterPages=_page_decor)
    return output_path


# ---------------------------------------------------------------------------
# Prediction report content
# ---------------------------------------------------------------------------

def _prediction_kpis(pred: dict, styles: dict) -> list:
    result = pred.get("prediction")
    task = pred.get("task_type", "regression")
    if pred.get("mode") == "batch":
        summary = pred.get("summary") or {}
        rows = result if isinstance(result, list) else []
        if task == "regression":
            kpis = [("Rows predicted", str(summary.get("count", len(rows)))), ("Average prediction", _fmt(summary.get("average_prediction"), 3)), ("Minimum", _fmt(summary.get("minimum_prediction"), 3)), ("Maximum", _fmt(summary.get("maximum_prediction"), 3))]
        else:
            counts = summary.get("class_counts") or {}
            top = sorted(counts.items(), key=lambda kv: kv[1], reverse=True)[:3]
            kpis = [("Rows predicted", str(summary.get("count", len(rows))))] + [(str(k)[:10], str(v)) for k, v in top]
            while len(kpis) < 4:
                kpis.append(("Classes", str(len(counts))))
        return kpis
    if task == "regression":
        interval = f"± {_fmt(((result.get('interval_upper') or 0) - (result.get('value') or 0)), 4)}" if result.get("interval_lower") is not None else "—"
        return [("Predicted value", _fmt(result.get("value"), 4)), ("Lower bound (95%)", _fmt(result.get("interval_lower"), 4)), ("Upper bound (95%)", _fmt(result.get("interval_upper"), 4)), ("Interval half-width", interval)]
    return [("Predicted class", str(result.get("label", "—"))[:14]), ("Confidence", _pct(result.get("confidence"))), ("Probability margin", _fmt(result.get("margin"), 3)), ("Task", "Classification")]


def _p_prediction_summary(pred: dict, styles: dict, heading: str = "Prediction details", compact: bool = False) -> Table:
    result = pred.get("prediction")
    task = pred.get("task_type", "regression")
    lines: list[str] = []
    meta_line = (
        f"<b>{_esc(heading)}</b><br/>"
        f"Model: {_esc(pred.get('model_name', '—'))} · Mode: {_esc(pred.get('mode', 'single'))} · "
        f"Target: {_esc(pred.get('target_column', '—'))} · Created: {_esc(_date(pred.get('created_at')))}"
    )
    lines.append(meta_line)
    if isinstance(result, list):
        summary = pred.get("summary") or {}
        if task == "regression":
            lines.append(f"Rows: {len(result)} · Average prediction: <b>{_fmt(summary.get('average_prediction'), 4)}</b> · Range: {_fmt(summary.get('minimum_prediction'), 3)} to {_fmt(summary.get('maximum_prediction'), 3)}")
        else:
            counts = summary.get("class_counts") or {}
            lines.append("Rows: " + str(len(result)) + " · Class counts: " + ", ".join(f"{_esc(k)}: {v}" for k, v in counts.items()) + (f" · Average confidence: {_pct(summary.get('average_confidence'))}" if summary.get("average_confidence") is not None else ""))
        if summary.get("actual_comparison"):
            comp = summary["actual_comparison"]
            if task == "regression":
                lines.append(f"Comparison with actual values: MAE {_fmt(comp.get('mae'))} · RMSE {_fmt(comp.get('rmse'))} · R² {_fmt(comp.get('r2'))}")
            else:
                lines.append(f"Comparison with actual values: accuracy {_pct(comp.get('accuracy'))} on {comp.get('count')} rows")
    elif isinstance(result, dict):
        if task == "regression":
            interval = ""
            if result.get("interval_lower") is not None:
                interval = f" · 95% prediction interval: {_fmt(result.get('interval_lower'), 4)} to {_fmt(result.get('interval_upper'), 4)}"
            lines.append(f"Predicted <b>{_esc(pred.get('target_column'))}</b>: <b>{_fmt(result.get('value'), 4)}</b>{interval}")
        else:
            lines.append(f"Predicted class: <b>{_esc(result.get('label'))}</b> · Confidence: <b>{_pct(result.get('confidence'))}</b>")
            if result.get("probabilities"):
                lines.append("Class probabilities: " + ", ".join(f"{_esc(p['label'])} {_pct(p['probability'])}" for p in result["probabilities"][:6]))
        inputs = pred.get("inputs") or {}
        if isinstance(inputs, dict) and inputs:
            lines.append("Inputs: " + ", ".join(f"{_esc(k)} = {_esc(_fmt(v, 3) if isinstance(v, (int, float)) else v)}" for k, v in list(inputs.items())[:20]))
    box = Table([[Paragraph("<br/>".join(lines), styles["callout"])]], colWidths=[A4[0] - 80])
    box.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), LIGHTER), ("BOX", (0, 0), (-1, -1), 0.5, BORDER), ("LEFTPADDING", (0, 0), (-1, -1), 10), ("RIGHTPADDING", (0, 0), (-1, -1), 10), ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
    return box


def _prediction_rows_table(pred: dict, styles: dict, limit: int = 35) -> Table | None:
    result = pred.get("prediction")
    if not isinstance(result, list) or not result:
        return None
    task = pred.get("task_type", "regression")
    feature_names = list((result[0].get("inputs") or {}).keys())
    show_features = feature_names[:6]
    header = ["#"] + [f[:14] for f in show_features]
    if task == "regression":
        header += ["Predicted", "95% interval", "Actual", "Error"]
    else:
        header += ["Predicted", "Confidence", "Actual", "Correct"]
    rows = [header]
    for r in result[:limit]:
        row = [str(r.get("row", ""))] + [_fmt((r.get("inputs") or {}).get(f), 3) if isinstance((r.get("inputs") or {}).get(f), (int, float)) else str((r.get("inputs") or {}).get(f, "") or "—")[:18] for f in show_features]
        if task == "regression":
            interval = ""
            if r.get("interval_lower") is not None:
                interval = f"{_fmt(r.get('interval_lower'), 2)} – {_fmt(r.get('interval_upper'), 2)}"
            row += [_fmt(r.get("value"), 4), interval or "—", _fmt(r.get("actual"), 4), _fmt(r.get("error"), 4)]
        else:
            row += [str(r.get("label", "—"))[:16], _pct(r.get("confidence")), str(r.get("actual", "—"))[:16], ("Yes" if r.get("correct") else "No") if r.get("correct") is not None else "—"]
        rows.append(row)
    # Width budget: 520 pt.
    n = len(header)
    if task == "regression":
        fixed = [22, 56, 96, 42, 38]
        feature_w = max(28, (520 - sum(fixed)) / max(1, len(show_features)))
        widths = [22] + [feature_w] * len(show_features) + fixed[1:]
    else:
        fixed = [22, 64, 44, 46, 38]
        feature_w = max(28, (520 - sum(fixed)) / max(1, len(show_features)))
        widths = [22] + [feature_w] * len(show_features) + fixed[1:]
    table_data = [[Paragraph(_esc(c), styles["cell_head"]) for c in rows[0]]]
    for row in rows[1:]:
        table_data.append([Paragraph(_esc(c), styles["cell"]) for c in row])
    return _table(table_data, widths, header=True)


def _training_overview_for_prediction(training: dict | None, pred: dict) -> dict:
    if training:
        return training
    return {
        "id": pred.get("training_id"),
        "name": pred.get("training_name") or "Linked training run",
        "task_type": pred.get("task_type", "regression"),
        "target_column": pred.get("target_column", "target"),
        "feature_columns": list((pred.get("inputs") or {}).keys()) if isinstance(pred.get("inputs"), dict) else [],
        "models": [],
    }


def generate_prediction_pdf(training: dict | None, pred: dict, output_path: str, user_name: str, report_title: str | None = None) -> str:
    styles = _styles()
    task = pred.get("task_type", "regression")
    title = report_title or ("Prediction Results Report" if pred.get("mode") == "batch" else "Prediction Report")
    training = _training_overview_for_prediction(training, pred)
    story = _cover(training, styles, title, user_name, extra_label=f"Prediction {pred.get('id')}")
    story.append(_p("1. Prediction summary", styles["h1"]))
    story.append(_kpi_row(_prediction_kpis(pred, styles), styles))
    story.append(Spacer(1, 10))
    story.append(_p_prediction_summary(pred, styles, heading="Result details"))
    story.append(Spacer(1, 8))

    story.append(_p("2. Inputs and predicted values", styles["h1"]))
    result = pred.get("prediction")
    if isinstance(result, dict):
        inputs = pred.get("inputs") or {}
        rows = [["Input feature", "Value entered"]]
        for k, v in inputs.items():
            rows.append([str(k), _fmt(v, 4) if isinstance(v, (int, float)) and not isinstance(v, bool) else str(v)])
        table_data = [[Paragraph(_esc(c), styles["cell_head"]) for c in rows[0]]]
        for row in rows[1:]:
            table_data.append([Paragraph(_esc(row[0]), styles["cell_bold"]), Paragraph(_esc(row[1]), styles["cell"])])
        story.append(_table(table_data, [220, 300], header=True))
        if task == "regression":
            story.append(_p(f"<b>Prediction:</b> {_fmt((result or {}).get('value'), 4)} {_esc(pred.get('target_column'))}. "
                            + (f"Approximate 95% interval: {_fmt(result.get('interval_lower'), 4)} to {_fmt(result.get('interval_upper'), 4)}. " if result.get("interval_lower") is not None else "")
                            + "The interval comes from the spread of errors on held-out test data.", styles["body"]))
        else:
            probs = (result or {}).get("probabilities") or []
            if probs:
                prob_rows = [["Class", "Model probability"]]
                for p in probs[:10]:
                    prob_rows.append([str(p["label"]), _pct(p.get("probability"), 2)])
                table_data = [[Paragraph(_esc(c), styles["cell_head"]) for c in prob_rows[0]]]
                for row in prob_rows[1:]:
                    table_data.append([Paragraph(_esc(row[0]), styles["cell"]), Paragraph(_esc(row[1]), styles["cell"])])
                story.append(Spacer(1, 8))
                story.append(_p("Class probabilities", styles["h2"]))
                story.append(_table(table_data, [220, 160], header=True))
            story.append(_p(f"<b>Predicted class:</b> {_esc((result or {}).get('label'))} with confidence {_pct((result or {}).get('confidence'))}. "
                            "Confidence is the model's probability estimate for the selected class. It is not a guarantee of correctness.", styles["body"]))
    else:
        table = _prediction_rows_table(pred, styles, limit=35)
        if table is not None:
            story.append(table)
            total = len(result or [])
            if total > 35:
                story.append(_p(f"Showing the first 35 of {total} rows. The Excel export contains every row.", styles["small"]))
        if pred.get("summary", {}).get("actual_comparison"):
            comp = pred["summary"]["actual_comparison"]
            story.append(Spacer(1, 6))
            if task == "regression":
                story.append(_p(f"<b>Comparison with actual values:</b> {comp.get('count')} rows · MAE {_fmt(comp.get('mae'))} · RMSE {_fmt(comp.get('rmse'))} · R² {_fmt(comp.get('r2'))}.", styles["body"]))
            else:
                story.append(_p(f"<b>Comparison with actual values:</b> {comp.get('correct')} of {comp.get('count')} rows correct (accuracy {_pct(comp.get('accuracy'))}).", styles["body"]))

    if pred.get("mode") == "single" and pred.get("explanations"):
        story.append(_p("3. Why the model gave this result", styles["h1"]))
        story.append(_p("Each feature is replaced with a typical training value, one at a time, and the prediction is recalculated. The change shows how much that input pushed the result. The contributions are approximate because inputs can interact.", styles["body"]))
        exp_rows = [["Feature", "Value entered", "Typical value", "Influence", "Share"]]
        for e in pred["explanations"][:12]:
            unit = " pts" if task == "classification" else ""
            val = float(e.get("contribution") or 0)
            arrow = "▲" if val > 0 else "▼" if val < 0 else "•"
            exp_rows.append([str(e["feature"]), str(e.get("input_value", "—")), str(e.get("typical_value", "—")), f"{arrow} {abs(val) * (100 if task == 'classification' else 1):,.4g}{unit}", f"{e.get('impact_pct', 0)}%"])
        table_data = [[Paragraph(_esc(c), styles["cell_head"]) for c in exp_rows[0]]]
        for row in exp_rows[1:]:
            table_data.append([Paragraph(_esc(c), styles["cell"]) for c in row])
        story.append(_table(table_data, [125, 95, 95, 115, 50], header=True))
        story.append(Spacer(1, 7))
        for e in pred["explanations"][:5]:
            story.append(_p("• " + _esc(e.get("text", "")), styles["body"]))
    elif pred.get("mode") == "batch":
        story.append(_p("3. Batch prediction notes", styles["h1"]))
        story.append(_p("Local feature explanations are generated for single predictions. For batch files, review the model-level feature importance and drift report on the Model Training page.", styles["body"]))

    # Model & limitations
    story.append(_p("4. Model information and limitations", styles["h1"]))
    summary = training.get("metrics_summary") or {}
    if training.get("models"):
        models = training.get("models") or []
        best = next((m for m in models if m.get("is_best")), {})
        met = best.get("metrics") or {}
        story.append(_p(f"<b>Model:</b> {_esc(best.get('name', pred.get('model_name', '—')))} · <b>Training run:</b> {_esc(training.get('name', '—'))} · <b>Selected by:</b> highest cross-validation score.", styles["body"]))
        if task == "regression":
            story.append(_p(f"Held-out test metrics: MAE {_fmt(met.get('mae'))} · RMSE {_fmt(met.get('rmse'))} · R² {_fmt(met.get('r2'))} · CV R² {_fmt((best.get('cv') or {}).get('mean'))}.", styles["body"]))
        else:
            story.append(_p(f"Held-out test metrics: accuracy {_pct(met.get('accuracy'))} · precision {_pct(met.get('precision'))} · recall {_pct(met.get('recall'))} · F1 {_fmt(met.get('f1'))} · ROC-AUC {_fmt(met.get('roc_auc'))} · CV mean {_fmt((best.get('cv') or {}).get('mean'))}.", styles["body"]))
    else:
        story.append(_p(f"<b>Model:</b> {_esc(pred.get('model_name', '—'))} · <b>Training run:</b> {_esc(pred.get('training_name', '—'))}.", styles["body"]))
    limitations = training.get("limitations") or [
        "No model can guarantee 100% accuracy. This result is an estimate based on historical patterns.",
        "Predictions are less reliable for inputs outside the range of the training data.",
        "Review the model card and test metrics before using predictions for important decisions.",
    ]
    for item in limitations:
        story.append(_p("• " + _esc(item), styles["body"]))
    if training.get("recommendations"):
        story.append(_p("Next steps", styles["h2"]))
        for item in training["recommendations"][:5]:
            story.append(_p("• " + _esc(item), styles["body"]))
    story.append(Spacer(1, 14))
    conclusion = (
        f"This report records a {_esc(pred.get('mode'))} prediction made on {_esc(_date(pred.get('created_at')))} with "
        f"{_esc(pred.get('model_name', 'the selected model'))}. Add actual outcomes later to compare predictions with reality, "
        "and monitor drift when new data arrives."
    )
    story.append(_callout(conclusion, styles, background=colors.HexColor("#ECFDF5"), border=GREEN))
    story.append(Spacer(1, 14))
    story.append(_p("Report prepared automatically by AIPulse Analytics. Detailed prediction rows are available in the Excel export.", styles["small"]))
    doc = _styled_doc(output_path, title)
    doc.build(story, onFirstPage=_page_decor, onLaterPages=_page_decor)
    return output_path


# ---------------------------------------------------------------------------
# Excel reports
# ---------------------------------------------------------------------------

HEADER_FILL = PatternFill("solid", fgColor="0F172A")
HEADER_FONT = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
TITLE_FONT = Font(name="Calibri", size=15, bold=True, color="0F172A")
SUB_FONT = Font(name="Calibri", size=10, bold=True, color="4F46E5")
BODY_FONT = Font(name="Calibri", size=10, color="334155")
BOLD_FONT = Font(name="Calibri", size=10, bold=True, color="0F172A")
THIN = Side(style="thin", color="E2E8F0")
BORDER_ALL = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
ALT_FILL = PatternFill("solid", fgColor="F8FAFC")
CALLOUT_FILL = PatternFill("solid", fgColor="EEF2FF")


def _write_table(ws, start_row: int, headers: list[str], rows: list[list[Any]], widths: list[int] | None = None, number_formats: dict[int, str] | None = None) -> int:
    for c, h in enumerate(headers, start=1):
        cell = ws.cell(row=start_row, column=c, value=h)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        cell.border = BORDER_ALL
    ws.row_dimensions[start_row].height = 22
    for r_idx, row in enumerate(rows, start=start_row + 1):
        for c_idx, value in enumerate(row, start=1):
            cell = ws.cell(row=r_idx, column=c_idx, value=value)
            cell.font = BODY_FONT
            cell.border = BORDER_ALL
            cell.alignment = Alignment(vertical="top", wrap_text=isinstance(value, str) and len(value) > 30)
            if r_idx % 2 == 0:
                cell.fill = ALT_FILL
            if number_formats and c_idx in number_formats and isinstance(value, (int, float)):
                cell.number_format = number_formats[c_idx]
    if widths:
        for i, w in enumerate(widths, start=1):
            ws.column_dimensions[get_column_letter(i)].width = w
    return start_row + len(rows) + 2


def _auto_widths(ws, max_width: int = 46) -> None:
    for col in ws.columns:
        letter = get_column_letter(col[0].column)
        longest = 10
        for cell in col:
            if cell.value is not None:
                for line in str(cell.value).split("\n"):
                    longest = max(longest, min(len(line) + 2, max_width + 8))
        ws.column_dimensions[letter].width = min(max_width, longest)


def _sheet_title(ws, title: str, subtitle: str) -> None:
    ws["A1"] = title
    ws["A1"].font = TITLE_FONT
    ws["A2"] = subtitle
    ws["A2"].font = Font(name="Calibri", size=9, color="64748B")
    ws.row_dimensions[1].height = 24
    ws.freeze_panes = "A4"


def generate_training_excel(training: dict, profile: dict | None, predictions: list[dict], output_path: str, user_name: str) -> str:
    wb = Workbook()
    task = training.get("task_type", "regression")
    summary = training.get("metrics_summary") or {}
    pre = training.get("preprocessing") or {}
    models = training.get("models") or []

    # Overview
    ws = wb.active
    ws.title = "Overview"
    _sheet_title(ws, "AIPulse Analytics — Model Training & Evaluation Report", training.get("name", ""))
    r = 4
    info = [
        ("Training run", training.get("name")), ("Training ID", training.get("id")), ("Prepared for", user_name),
        ("Generated at (UTC)", _now()), ("Dataset", (training.get("dataset") or {}).get("name")), ("Target column", training.get("target_column")),
        ("Task type", task), ("Model selection", summary.get("best_model_name")), ("Primary metric", "R² Score" if task == "regression" else "Accuracy"),
        ("Best test score", summary.get("best_test_score")), ("Best CV mean", summary.get("best_cv_mean")), ("Best CV std", summary.get("best_cv_std")),
        ("Models compared", summary.get("model_count", len(models))), ("Train rows", pre.get("train_rows")), ("Test rows", pre.get("test_rows")),
        ("Trained at (UTC)", _date(training.get("completed_at"))),
    ]
    ws["A4"] = "Project information"; ws["A4"].font = SUB_FONT
    r = 5
    for label, value in info:
        ws.cell(row=r, column=1, value=label).font = BOLD_FONT
        ws.cell(row=r, column=2, value=value).font = BODY_FONT
        r += 1
    r += 1
    ws.cell(row=r, column=1, value="Why this model was selected").font = SUB_FONT
    r += 1
    ws.merge_cells(start_row=r, start_column=1, end_row=r + 3, end_column=8)
    cell = ws.cell(row=r, column=1, value=training.get("explanation", ""))
    cell.alignment = Alignment(wrap_text=True, vertical="top")
    cell.font = BODY_FONT
    cell.fill = CALLOUT_FILL
    r += 5
    ws.cell(row=r, column=1, value="Limitations").font = SUB_FONT; r += 1
    for item in training.get("limitations") or []:
        ws.cell(row=r, column=1, value="• " + item).font = BODY_FONT
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=8)
        r += 1
    r += 1
    ws.cell(row=r, column=1, value="Recommendations").font = SUB_FONT; r += 1
    for item in training.get("recommendations") or []:
        ws.cell(row=r, column=1, value="• " + item).font = BODY_FONT
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=8)
        r += 1
    ws.column_dimensions["A"].width = 24
    ws.column_dimensions["B"].width = 70

    # Dataset
    ws = wb.create_sheet("Dataset")
    _sheet_title(ws, "Dataset Overview", (training.get("dataset") or {}).get("name", ""))
    r = 4
    if profile:
        stats = [
            ("Rows", profile.get("rows")), ("Columns", profile.get("columns_count")), ("Numeric columns", profile.get("numeric_columns")),
            ("Categorical columns", profile.get("categorical_columns")), ("Missing cells", profile.get("missing_cells")),
            ("Missing %", profile.get("missing_pct")), ("Duplicate rows", profile.get("duplicate_rows")),
            ("Quality score", (profile.get("quality") or {}).get("score")), ("Quality grade", (profile.get("quality") or {}).get("grade")),
            ("Rows used for training", pre.get("rows_used")),
        ]
        for label, value in stats:
            ws.cell(row=r, column=1, value=label).font = BOLD_FONT
            ws.cell(row=r, column=2, value=value).font = BODY_FONT
            r += 1
        r += 1
        cols = profile.get("columns") or []
        rows = []
        for col in cols:
            detail = ""
            if col["kind"] == "numeric":
                detail = f"{col.get('min')} to {col.get('max')} (mean {col.get('mean')})"
            else:
                detail = ", ".join(f"{t['value']} ({t['count']})" for t in (col.get("top_values") or [])[:4])
            rows.append([col["name"], col["kind"], col.get("dtype"), col["missing"], col["missing_pct"], col["unique"], col.get("mean"), col.get("std"), col.get("min"), col.get("max"), detail])
        r = _write_table(ws, r, ["Column", "Kind", "Dtype", "Missing", "Missing %", "Unique", "Mean", "Std", "Min", "Max", "Top values / range"], rows, [24, 12, 12, 10, 11, 9, 12, 12, 12, 12, 48])
    else:
        ws["A4"] = "Dataset profile was not available."

    # Preprocessing
    ws = wb.create_sheet("Preprocessing")
    _sheet_title(ws, "Data Cleaning & Preprocessing Summary", training.get("name", ""))
    r = 4
    pre_rows = [
        ["Rows (raw)", pre.get("rows_raw")], ["Rows after cleaning", pre.get("rows_after_cleaning")], ["Rows used", pre.get("rows_used")],
        ["Train rows", pre.get("train_rows")], ["Test rows", pre.get("test_rows")], ["Test share (%)", pre.get("test_pct")],
        ["Duplicate rows removed", pre.get("duplicates_removed")], ["Missing cells before", pre.get("missing_cells_before")],
        ["Columns dropped", ", ".join(pre.get("columns_dropped") or []) or "None"],
        ["Numeric features", ", ".join(pre.get("features_numeric") or []) or "None"],
        ["Categorical features", ", ".join(pre.get("features_categorical") or []) or "None"],
        ["Excluded columns", "; ".join(f"{e['column']}: {e['reason']}" for e in (pre.get("excluded_columns") or [])) or "None"],
        ["Skipped models", "; ".join(pre.get("skipped_models") or []) or "None"],
        ["Cross-validation folds", pre.get("cv_folds")], ["Train/test split", pre.get("split")], ["Imputation", pre.get("imputation")],
        ["Tuning", pre.get("tuning")], ["Selection rule", pre.get("selection_rule")],
    ]
    r = _write_table(ws, r, ["Item", "Detail"], pre_rows, [32, 100])
    for row in ws.iter_rows(min_row=5, max_row=r, min_col=2, max_col=2):
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top")

    # Models
    ws = wb.create_sheet("Models")
    _sheet_title(ws, "Model Comparison", "Cross-validation on the training split; test scores on the held-out test split.")
    headers = ["Selected", "Model", "Algorithm key", "Test score", "CV mean", "CV std", "Train score", "Overfit gap"]
    if task == "regression":
        headers += ["MAE", "MSE", "RMSE", "R2", "MAPE %"]
    else:
        headers += ["Accuracy", "Precision", "Recall", "F1", "ROC-AUC"]
    headers += ["Best params (JSON)"]
    rows = []
    for m in sorted(models, key=lambda m: (m.get("cv") or {}).get("mean") if (m.get("cv") or {}).get("mean") is not None else -999, reverse=True):
        met = m.get("metrics") or {}; tr = m.get("train_metrics") or {}; cv = m.get("cv") or {}
        primary_test = met.get("r2") if task == "regression" else met.get("accuracy")
        primary_train = tr.get("r2") if task == "regression" else tr.get("accuracy")
        gap = None
        if cv.get("train_mean") is not None and cv.get("mean") is not None:
            gap = round(cv["train_mean"] - cv["mean"], 4)
        row = ["Yes" if m.get("is_best") else "", m["name"], m["algorithm"], primary_test, cv.get("mean"), cv.get("std"), primary_train, gap]
        if task == "regression":
            row += [met.get("mae"), met.get("mse"), met.get("rmse"), met.get("r2"), met.get("mape")]
        else:
            row += [met.get("accuracy"), met.get("precision"), met.get("recall"), met.get("f1"), met.get("roc_auc")]
        row.append(str(m.get("params") or {}))
        rows.append(row)
    r = _write_table(ws, 4, headers, rows)
    ws.freeze_panes = "A5"
    for row in ws.iter_rows(min_row=5, max_row=4 + len(rows), min_col=4, max_col=len(headers) - 1):
        for cell in row:
            if isinstance(cell.value, float):
                cell.number_format = "0.0000"

    # Test results / charts data
    charts = training.get("charts") or {}
    if task == "regression" and charts.get("actual_vs_predicted"):
        ws = wb.create_sheet("Test Results")
        _sheet_title(ws, "Held-out Test Predictions (Selected Model)", training.get("name", ""))
        rows = [[r.get("index", i), r.get("time"), r.get("actual"), r.get("predicted"), round((r.get("actual") or 0) - (r.get("predicted") or 0), 6)] for i, r in enumerate(charts["actual_vs_predicted"])]
        _write_table(ws, 4, ["Row", "Time", "Actual", "Predicted", "Residual"], rows, [8, 22, 14, 14, 14])
    elif task == "classification" and charts.get("confusion_matrix"):
        ws = wb.create_sheet("Confusion Matrix")
        _sheet_title(ws, "Confusion Matrix (Held-out Test Set)", training.get("name", ""))
        cm = charts["confusion_matrix"]
        labels = cm.get("labels") or []
        matrix = cm.get("matrix") or []
        rows = [[str(labels[j]) for j in range(len(labels))]] if labels else []
        for i, row in enumerate(matrix):
            rows.append([str(labels[i]) if i < len(labels) else str(i)] + [int(v) for v in row])
        if rows:
            _write_table(ws, 4, ["Actual \\ Predicted"] + [str(l) for l in labels], [[r[0]] + r[1:] for r in rows[1:]], None)

    # Predictions linked
    ws = wb.create_sheet("Predictions")
    _sheet_title(ws, "Linked Predictions", "Predictions created with this training run before the report was generated.")
    if predictions:
        r = 4
        for idx, pred in enumerate(predictions, start=1):
            ws.cell(row=r, column=1, value=f"Prediction {idx}: {pred.get('id')} · {_date(pred.get('created_at'))} · {pred.get('mode')} · {pred.get('model_name')}").font = SUB_FONT
            r += 1
            result = pred.get("prediction")
            if isinstance(result, dict):
                rows = [[k, str(v), "", str(result.get("value") if task == "regression" else result.get("label")), _pct(result.get("confidence")) if task == "classification" else "", ""] for k, v in (pred.get("inputs") or {}).items()]
                r = _write_table(ws, r, ["Input", "Value", "", "Prediction", "Confidence", "Actual"], rows, [24, 22, 4, 20, 14, 16])
            elif isinstance(result, list):
                feature_names = list((result[0].get("inputs") or {}).keys())
                rows = []
                for row in result:
                    base = [row.get("row")] + [(row.get("inputs") or {}).get(f) for f in feature_names]
                    if task == "regression":
                        base += [row.get("value"), row.get("interval_lower"), row.get("interval_upper"), row.get("actual"), row.get("error")]
                    else:
                        base += [row.get("label"), row.get("confidence"), row.get("actual"), row.get("correct")]
                    rows.append(base)
                if task == "regression":
                    headers = ["Row"] + feature_names + ["Predicted", "Interval lower", "Interval upper", "Actual", "Error"]
                else:
                    headers = ["Row"] + feature_names + ["Predicted class", "Confidence", "Actual", "Correct"]
                r = _write_table(ws, r, headers, rows, None)
            r += 1
    else:
        ws["A4"] = "No predictions were linked to this training run. Generate predictions on the Predict page and include them when you create the report."

    # Feature importance
    ws = wb.create_sheet("Feature Importance")
    _sheet_title(ws, "Feature Importance", "Permutation importance on the held-out test set for the selected model.")
    rows = [[i, r.get("feature"), r.get("importance"), r.get("std")] for i, r in enumerate(training.get("feature_importance") or [], start=1)]
    _write_table(ws, 4, ["Rank", "Feature", "Mean score drop", "Std"], rows, [8, 32, 18, 12])
    ws["A" + str(6 + len(rows))] = "Higher values mean the model relies on the feature more. Negative values mean shuffling the feature did not hurt the score."
    ws["A" + str(6 + len(rows))].font = Font(name="Calibri", size=9, italic=True, color="64748B")

    # Formatting touches for all sheets
    for sheet in wb.worksheets:
        sheet.sheet_view.showGridLines = False
    for sheet in (wb["Overview"], wb["Dataset"], wb["Preprocessing"], wb["Models"]):
        sheet.freeze_panes = sheet.freeze_panes or "A4"

    wb.save(output_path)
    return output_path


def generate_prediction_excel(training: dict | None, pred: dict, output_path: str, user_name: str) -> str:
    wb = Workbook()
    task = pred.get("task_type", "regression")

    ws = wb.active
    ws.title = "Summary"
    _sheet_title(ws, "AIPulse Analytics — Prediction Report", f"{pred.get('mode', 'single').title()} prediction")
    result = pred.get("prediction")
    meta = [
        ("Prediction ID", pred.get("id")), ("Prepared for", user_name), ("Generated at (UTC)", _now()),
        ("Created at (UTC)", _date(pred.get("created_at"))), ("Mode", pred.get("mode")), ("Model", pred.get("model_name")),
        ("Training run", pred.get("training_name")), ("Training ID", pred.get("training_id")), ("Task type", task), ("Target column", pred.get("target_column")),
    ]
    if isinstance(result, dict):
        if task == "regression":
            meta += [("Predicted value", result.get("value")), ("95% interval lower", result.get("interval_lower")), ("95% interval upper", result.get("interval_upper"))]
        else:
            meta += [("Predicted class", result.get("label")), ("Confidence", result.get("confidence")), ("Probability margin", result.get("margin"))]
    else:
        summary = pred.get("summary") or {}
        meta += [("Rows predicted", len(result or [])), ("Average prediction", summary.get("average_prediction")),
                 ("Minimum prediction", summary.get("minimum_prediction")), ("Maximum prediction", summary.get("maximum_prediction"))]
    r = 4
    for label, value in meta:
        ws.cell(row=r, column=1, value=label).font = BOLD_FONT
        ws.cell(row=r, column=2, value=value).font = BODY_FONT
        r += 1
    ws.column_dimensions["A"].width = 26
    ws.column_dimensions["B"].width = 72
    if pred.get("summary", {}).get("actual_comparison"):
        comp = pred["summary"]["actual_comparison"]
        r += 1
        ws.cell(row=r, column=1, value="Comparison with actual values").font = SUB_FONT
        r += 1
        for k, v in comp.items():
            ws.cell(row=r, column=1, value=k).font = BOLD_FONT
            ws.cell(row=r, column=2, value=v if not isinstance(v, (dict, list)) else str(v)).font = BODY_FONT
            r += 1

    # Predictions sheet
    ws2 = wb.create_sheet("Predictions")
    _sheet_title(ws2, "Prediction Results", pred.get("training_name") or "")
    if isinstance(result, dict):
        inputs = pred.get("inputs") or {}
        rows = []
        for k, v in inputs.items():
            rows.append([k, v, "", ""])
        rows.append(["", "", "", ""])
        if task == "regression":
            rows.append(["PREDICTION", result.get("value"), "Interval lower (95%)", result.get("interval_lower")])
            rows.append(["", "", "Interval upper (95%)", result.get("interval_upper")])
        else:
            rows.append(["PREDICTION", result.get("label"), "Confidence", result.get("confidence")])
            for p in result.get("probabilities") or []:
                rows.append(["Class probability", p.get("label"), "Probability", p.get("probability")])
        _write_table(ws2, 4, ["Field", "Value", "Field", "Value"], rows, [24, 24, 24, 24])
    else:
        rows = []
        feature_names = list((result[0].get("inputs") or {}).keys()) if result else []
        for row in result or []:
            base = [row.get("row")] + [(row.get("inputs") or {}).get(f) for f in feature_names]
            if task == "regression":
                base += [row.get("value"), row.get("interval_lower"), row.get("interval_upper"), row.get("actual"), row.get("error"), row.get("abs_error")]
            else:
                base += [row.get("label"), row.get("confidence"), row.get("margin"), row.get("probability"), row.get("actual"), row.get("correct")]
            rows.append(base)
        if task == "regression":
            headers = ["Row"] + feature_names + ["Predicted", "Interval lower", "Interval upper", "Actual", "Error", "Absolute error"]
        else:
            headers = ["Row"] + feature_names + ["Predicted class", "Confidence", "Margin", "Top probability", "Actual", "Correct"]
        _write_table(ws2, 4, headers, rows, None)
        for row_cells in ws2.iter_rows(min_row=5, max_row=4 + len(rows), min_col=1, max_col=len(headers)):
            for cell in row_cells:
                if isinstance(cell.value, float):
                    cell.number_format = "0.0000"

    # Explanations
    if pred.get("explanations"):
        ws3 = wb.create_sheet("Feature Influence")
        _sheet_title(ws3, "Local Feature Influence", "Perturbation-based explanation for this single prediction.")
        rows = [[e.get("feature"), str(e.get("input_value")), str(e.get("typical_value")), e.get("contribution"), e.get("direction"), e.get("impact_pct"), e.get("text")] for e in pred["explanations"]]
        _write_table(ws3, 4, ["Feature", "Input value", "Typical value", "Contribution", "Direction", "Impact %", "Plain-language explanation"], rows, [22, 16, 16, 14, 12, 10, 70])

    # Model info
    if training:
        ws4 = wb.create_sheet("Model Info")
        _sheet_title(ws4, "Model and Training Information", training.get("name") or "")
        summary = training.get("metrics_summary") or {}
        r = 4
        info = [("Training run", training.get("name")), ("Task type", training.get("task_type")), ("Target column", training.get("target_column")),
                ("Selected model", summary.get("best_model_name")), ("Best test score", summary.get("best_test_score")), ("Best CV mean", summary.get("best_cv_mean"))]
        for k, v in info:
            ws4.cell(row=r, column=1, value=k).font = BOLD_FONT
            ws4.cell(row=r, column=2, value=v).font = BODY_FONT
            r += 1
        r += 1
        models = training.get("models") or []
        rows = []
        for m in models:
            met = m.get("metrics") or {}; cv = m.get("cv") or {}
            rows.append([m["name"], "Yes" if m.get("is_best") else "", met.get("accuracy"), met.get("precision"), met.get("recall"), met.get("f1"), met.get("roc_auc"), met.get("mae"), met.get("rmse"), met.get("r2"), cv.get("mean"), cv.get("std")])
        r = _write_table(ws4, r, ["Model", "Selected", "Accuracy", "Precision", "Recall", "F1", "ROC-AUC", "MAE", "RMSE", "R2", "CV mean", "CV std"], rows, None)
        r += 1
        ws4.cell(row=r, column=1, value="Limitations").font = SUB_FONT
        r += 1
        for item in training.get("limitations") or []:
            ws4.cell(row=r, column=1, value="• " + item).font = BODY_FONT
            ws4.merge_cells(start_row=r, start_column=1, end_row=r, end_column=12)
            r += 1
        r += 1
        ws4.cell(row=r, column=1, value="Recommendations").font = SUB_FONT
        r += 1
        for item in training.get("recommendations") or []:
            ws4.cell(row=r, column=1, value="• " + item).font = BODY_FONT
            ws4.merge_cells(start_row=r, start_column=1, end_row=r, end_column=12)
            r += 1
        _auto_widths(ws4, 30)

    for sheet in wb.worksheets:
        sheet.sheet_view.showGridLines = False
    wb.save(output_path)
    return output_path
