import type { BackgroundSlideshowSettings } from "./settings";

// 透過の設定と削除で同じ名前を使うため、変数名はここにまとめる
export const TRANSPARENCY_VARS = [
	"--background-transparent",
	"--background-partially-transparent",
	"--background-tabs-transparent",
] as const;

export const TRANSPARENCY_ACTIVE_CLASS = "background-slideshow-active";

// 透過を適用している間かどうか。ポップアウトウィンドウがあるため、
// 判定は必ず対象の document に対して行う
export function isTransparencyActive(doc: Document): boolean {
	// 閉じかけのウィンドウでは body が取れないことがある
	if (!doc.body) return false;
	return doc.body.classList.contains(TRANSPARENCY_ACTIVE_CLASS);
}

const FALLBACK_RGB = "30, 30, 30";

// 背景色を調べるための一時要素に、直接指定するスタイル。
// styles.css に頼ると、有効化の直後（styles.css の読み込み前）は背景色が
// 透明になってしまうため、CSS クラスではなく要素に直接指定する。
const PROBE_STYLES = {
	display: "none",
	backgroundColor: "var(--background-primary)",
};

function getBackgroundRgb(doc: Document): string {
	// 一時要素の背景色に --background-primary を直接指定し、ブラウザに解決させた
	// rgb() 値を取得する。計算はその document を持つウィンドウにやらせ、
	// defaultView が取れないときだけグローバルにフォールバックする
	const el = doc.body.createDiv();
	el.setCssStyles(PROBE_STYLES);
	const view = doc.defaultView;
	const color = (
		view ? view.getComputedStyle(el) : getComputedStyle(el)
	).backgroundColor;
	el.remove();

	// ブラウザは常に "rgb(r, g, b)" または "rgba(r, g, b, a)" で返す
	const match = color.match(
		/^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/,
	);
	if (!match) {
		return FALLBACK_RGB;
	}

	// 透明（アルファ 0）は色が取れなかったとみなし、黒として使わない
	if (match[4] !== undefined && Number(match[4]) === 0) {
		return FALLBACK_RGB;
	}

	return `${match[1]}, ${match[2]}, ${match[3]}`;
}

// 透過は document ごとに設定する。ポップアウトウィンドウには
// それぞれの document の body に変数とクラスを付ける必要がある
export function applyTransparency(
	doc: Document,
	settings: BackgroundSlideshowSettings,
): void {
	if (!doc.body) return;
	const rgb = getBackgroundRgb(doc);
	const [paneVar, uiVar, tabVar] = TRANSPARENCY_VARS;
	doc.body.style.setProperty(
		paneVar,
		`rgba(${rgb}, ${settings.paneOpacity})`,
	);
	doc.body.style.setProperty(uiVar, `rgba(${rgb}, ${settings.uiOpacity})`);
	doc.body.style.setProperty(
		tabVar,
		`rgba(${rgb}, ${settings.tabOpacity})`,
	);
	doc.body.classList.add(TRANSPARENCY_ACTIVE_CLASS);
}

export function removeTransparency(doc: Document): void {
	if (!doc.body) return;
	doc.body.classList.remove(TRANSPARENCY_ACTIVE_CLASS);
	for (const name of TRANSPARENCY_VARS) {
		doc.body.style.removeProperty(name);
	}
}
