import {
	type App,
	TFile,
	TFolder,
	type TAbstractFile,
	normalizePath,
} from "obsidian";

// 背景として使える画像の拡張子。画像選択モーダルとフォルダ内の収集で共通の判定に使う
export const IMAGE_EXTENSIONS = [
	"jpg",
	"jpeg",
	"png",
	"gif",
	"webp",
	"svg",
	"bmp",
	"heic",
	"heif",
];

export function isImageFile(file: TFile): boolean {
	return IMAGE_EXTENSIONS.includes(file.extension.toLowerCase());
}

/**
 * Vault の中にある画像ファイルを返す。
 * 無いとき・フォルダを指しているときは null を返す（Vault の外は読まない）。
 */
export function findVaultFile(app: App, path: string): TFile | null {
	const file = app.vault.getAbstractFileByPath(normalizePath(path));
	return file instanceof TFile ? file : null;
}

/**
 * Vault の中にあるフォルダを返す。
 * 無いとき・ファイルを指しているとき・ルートフォルダのときは null を返す
 * （ルートは Vault 全体を読むことになるため対象外）。
 */
export function findVaultFolder(app: App, path: string): TFolder | null {
	const folder = app.vault.getFolderByPath(normalizePath(path));
	return folder instanceof TFolder && !folder.isRoot() ? folder : null;
}

/**
 * フォルダとそのサブフォルダにある画像ファイルをすべて集める。
 * 戻り値はパス順に並ぶ。
 */
export function collectFolderImages(folder: TFolder): TFile[] {
	const images: TFile[] = [];
	const walk = (entry: TAbstractFile): void => {
		if (entry instanceof TFile) {
			if (isImageFile(entry)) images.push(entry);
		} else if (entry instanceof TFolder) {
			for (const child of entry.children) walk(child);
		}
	};
	for (const child of folder.children) walk(child);
	return images.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * path が folderPath の内側（またはフォルダ自身）なら true を返す。
 * フォルダ自身も含めるのは、フォルダの改名・削除イベントを拾うため。
 */
export function isPathWithinFolder(path: string, folderPath: string): boolean {
	const normalizedPath = normalizePath(path);
	const normalizedFolder = normalizePath(folderPath);
	if (normalizedFolder === "") return false;
	return (
		normalizedPath === normalizedFolder ||
		normalizedPath.startsWith(`${normalizedFolder}/`)
	);
}
