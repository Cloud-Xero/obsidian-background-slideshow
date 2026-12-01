import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/settings";

const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const read = (path: string) =>
	readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// 見出しの行番号を返す（部分文字列ではなく行単位で比較する）
const headingIndex = (heading: string): number =>
	readme.split("\n").findIndex((l) => l.trim() === heading);

// 見出しから次の同階層以上の見出しまでを取り出す
const section = (heading: string): string => {
	const lines = readme.split("\n");
	const start = lines.findIndex((l) => l.trim() === heading);
	if (start < 0) return "";
	const level = heading.match(/^#+/)![0].length;
	const rest = lines.slice(start + 1);
	const end = rest.findIndex((l) => {
		const m = l.match(/^(#+)\s/);
		return m !== null && m[1]!.length <= level;
	});
	return (end < 0 ? rest : rest.slice(0, end)).join("\n");
};

describe("README のネットワーク利用とプライバシーの記述", () => {
	const network = section("## Network use and privacy");

	it("Network use and privacy セクションが存在する", () => {
		expect(network.length).toBeGreaterThan(0);
	});

	it("ランダム画像の取得先として Lorem Picsum を明記し、実装の取得先ホストと一致する", () => {
		expect(network).toContain("picsum.photos");
		expect(read("src/slideshow.ts")).toContain("https://picsum.photos/");
	});

	it("「Use random images」が既定で On という記述が実際の既定値と一致する", () => {
		expect(network).toMatch(/\*\*Use random images\*\* is On \(the default\)/);
		expect(DEFAULT_SETTINGS.useRandomImages).toBe(true);
	});

	it("README が参照する設定名が設定画面の実際のラベルに存在する", () => {
		expect(read("src/settings.ts")).toContain('name: "Use random images"');
	});

	it("URL 指定の画像がその URL から読み込まれることを明記している", () => {
		expect(network).toMatch(/Off and you add an image URL/);
	});

	it("Vault の画像はローカル読み込みで送信されず、テレメトリも無いと明記している", () => {
		expect(network).toMatch(/never sent anywhere/);
		expect(network).toMatch(/does not send telemetry or analytics/);
	});

	it("画面が見えていない間は切り替えと画像読み込みを止めると明記している", () => {
		expect(network).toMatch(/hidden or unfocused/);
		expect(network).toMatch(/slideshow pauses/);
		expect(network).toMatch(/no images are switched or loaded/);
	});
});

describe("README のスクリーンショット", () => {
	it("## Screenshots セクションが ## Features より前にある", () => {
		const screenshots = headingIndex("## Screenshots");
		const features = headingIndex("## Features");
		expect(screenshots).toBeGreaterThanOrEqual(0);
		expect(features).toBeGreaterThan(screenshots);
	});

	it("冒頭（Features より前）に画像が少なくとも1枚ある", () => {
		const head = readme
			.split("\n")
			.slice(0, headingIndex("## Features"))
			.join("\n");
		expect(head).toMatch(/!\[[^\]]*\]\(/);
	});

	it("README が参照する画像ファイルがすべて assets/readme/ に存在する", () => {
		const urls = [
			...readme.matchAll(
				/!\[[^\]]*\]\(https:\/\/raw\.githubusercontent\.com\/Cloud-Xero\/obsidian-background-slideshow\/[^)]+\)/g,
			),
		].map((m) => m[0]);
		expect(urls.length).toBeGreaterThanOrEqual(4);
		for (const url of urls) {
			const rel = url.match(/\/(assets\/readme\/[^)]+)\)/)?.[1];
			expect(rel, `assets/readme/ 配下を指す URL: ${url}`).toBeTruthy();
			expect(
				existsSync(new URL(`../${rel}`, import.meta.url)),
				`画像ファイルが存在しない: ${rel}`,
			).toBe(true);
		}
	});

	it("GIF を含む画像4点の合計サイズが 2MB 以内である", () => {
		const files = [
			"assets/readme/hero-light.jpg",
			"assets/readme/hero-dark.jpg",
			"assets/readme/settings.jpg",
			"assets/readme/fade-transition.gif",
		];
		const total = files.reduce(
			(sum, f) => sum + statSync(new URL(`../${f}`, import.meta.url)).size,
			0,
		);
		expect(total).toBeLessThanOrEqual(2 * 1024 * 1024);
	});
});

describe("README の Settings の表", () => {
	const settings = section("## Settings");

	it("画像のぼかしと明るさの行があり、既定値が実装の既定値と一致する", () => {
		expect(settings).toMatch(/\|\s*Image blur\s*\|[^|]*\|\s*0\s*\|/);
		expect(settings).toMatch(/\|\s*Image brightness\s*\|[^|]*\|\s*1\s*\|/);
		expect(DEFAULT_SETTINGS.imageBlur).toBe(0);
		expect(DEFAULT_SETTINGS.imageBrightness).toBe(1);
	});

	it("表の設定名が設定画面の実際のラベルに存在する", () => {
		const src = read("src/settings.ts");
		expect(src).toContain('name: "Image blur"');
		expect(src).toContain('name: "Image brightness"');
	});
});

describe("README の Vault ファイル一覧の記述", () => {
	const vaultList = section("### Vault file list");

	it("Vault file list セクションが Network use and privacy 配下に存在する", () => {
		expect(vaultList.length).toBeGreaterThan(0);
		expect(section("## Network use and privacy")).toContain(
			"### Vault file list",
		);
	});

	it("操作名が実際のメニュー名と一致し、全ファイル一覧を読むことが実装（vault.getFiles）と整合する", () => {
		expect(vaultList).toContain("**Add image from vault**");
		expect(read("src/settings.ts")).toContain('.setTitle("Add image from vault")');
		expect(vaultList).toMatch(/list of all files in your vault/);
		expect(read("src/ui/image-select-modal.ts")).toMatch(/vault\s*\.getFiles\(\)/);
	});

	it("一覧は保存・送信されず、保存されるのはパス・種別・有効フラグ・テーマのみと明記している", () => {
		expect(vaultList).toMatch(/not saved or sent anywhere/);
		expect(vaultList).toMatch(
			/paths of the entries you add, whether each entry is a file or a folder, whether each entry is enabled, and which theme each entry applies to/,
		);
	});

	it("設定に保存される画像データのキーが path・type・enabled・theme だけで、README の記述と一致する", () => {
		const src = read("src/settings.ts");
		const body = src.match(/interface ImageData\s*{([^}]*)}/)?.[1] ?? "";
		const keys = [...body.matchAll(/^\s*(\w+)\??:/gm)].map((m) => m[1]);
		expect(keys.sort()).toEqual(["enabled", "path", "theme", "type"]);
	});

	it("フォルダ指定の読み取りについて説明し、操作名と実装（getAllFolders）が一致する", () => {
		expect(vaultList).toContain("**Add folder from vault**");
		expect(read("src/settings.ts")).toContain(
			'.setTitle("Add folder from vault")',
		);
		expect(vaultList).toMatch(/list of folders in your vault/);
		expect(read("src/ui/folder-select-modal.ts")).toMatch(
			/vault\s*\.getAllFolders\(\)/,
		);
	});

	it("フォルダ内とサブフォルダの画像を読み、変更を監視し、ルートは選べないと明記している", () => {
		expect(vaultList).toMatch(/inside that folder and its subfolders/);
		expect(vaultList).toMatch(/added, deleted, or renamed/);
		expect(vaultList).toMatch(/root folder cannot be selected/);
	});
});

describe("README のテーマ別画像の記述", () => {
	it("画像・フォルダごとに Both themes / Light theme / Dark theme を選べると記載し、実装の選択肢と一致する", () => {
		expect(readme).toContain("**Both themes**");
		expect(readme).toContain("**Light theme**");
		expect(readme).toContain("**Dark theme**");
		const src = read("src/settings.ts");
		expect(src).toContain('.addOption("both", "Both themes")');
		expect(src).toContain('.addOption("light", "Light theme")');
		expect(src).toContain('.addOption("dark", "Dark theme")');
	});

	it("ランダム画像モードでは画像一覧を使わずテーマ別指定が効かないと明記している", () => {
		expect(readme).toMatch(
			/random image mode[^.]*per-entry theme settings do not apply/i,
		);
	});
});

describe("README の Commands とシャッフル設定", () => {
	const commands = section("## Commands");
	const settings = section("## Settings");

	it("次へ・前へ・一時停止のコマンドが記載され、実装のコマンド名と一致する", () => {
		expect(commands).toContain("**Next image**");
		expect(commands).toContain("**Previous image**");
		expect(commands).toContain("**Toggle pause**");
		const src = read("src/main.ts");
		expect(src).toContain('name: "Next image"');
		expect(src).toContain('name: "Previous image"');
		expect(src).toContain('name: "Toggle pause"');
	});

	it("コマンド ID が main.ts に登録されている", () => {
		const src = read("src/main.ts");
		for (const id of ["next-image", "previous-image", "toggle-pause"]) {
			expect(src).toContain(`id: "${id}"`);
		}
	});

	it("Settings 表に Shuffle images の行があり、既定値 Off が実装の既定値と一致する", () => {
		expect(settings).toMatch(/\|\s*Shuffle images\s*\|[^|]*\|\s*Off\s*\|/);
		expect(DEFAULT_SETTINGS.shuffleImages).toBe(false);
		expect(read("src/settings.ts")).toContain('name: "Shuffle images"');
	});
});

describe("README の Feedback セクションと issue テンプレート", () => {
	const feedback = section("## Feedback");
	const repo =
		"https://github.com/Cloud-Xero/obsidian-background-slideshow";

	it("## Feedback が ## Commands と ## Network use and privacy の間にある", () => {
		const commands = readme.indexOf("## Commands");
		const feedbackIndex = readme.indexOf("## Feedback");
		const network = readme.indexOf("## Network use and privacy");
		expect(commands).toBeGreaterThanOrEqual(0);
		expect(feedbackIndex).toBeGreaterThan(commands);
		expect(network).toBeGreaterThan(feedbackIndex);
	});

	it("不具合報告・機能要望・blank issue へのリンクがある", () => {
		expect(feedback).toContain(
			`${repo}/issues/new?template=bug_report.yml`,
		);
		expect(feedback).toContain(
			`${repo}/issues/new?template=feature_request.yml`,
		);
		expect(feedback).toContain(`${repo}/issues/new)`);
	});

	it("README が参照する issue form が .github/ISSUE_TEMPLATE/ にすべて存在する", () => {
		const templates = [
			...feedback.matchAll(/template=([A-Za-z0-9_.-]+)/g),
		].map((m) => m[1]);
		expect(templates.sort()).toEqual([
			"bug_report.yml",
			"feature_request.yml",
		]);
		for (const template of templates) {
			const path = `.github/ISSUE_TEMPLATE/${template}`;
			expect(
				existsSync(new URL(`../${path}`, import.meta.url)),
				`issue form が存在しない: ${path}`,
			).toBe(true);
		}
	});

	it("各 issue form が name と body を持ち、期待するラベルが付く", () => {
		// labels は flow 形式（["bug", "triage"]）とスカラ形式（bug）の両方があり得る
		const labelsOf = (path: string): string[] => {
			const m = read(path).match(/^labels:\s*(?:\[(.*)\]|(.*))$/m);
			return (m?.[1] ?? m?.[2] ?? "")
				.split(",")
				.map((s) => s.trim().replace(/^["']+|["']+$/g, ""))
				.filter((s) => s.length > 0);
		};
		const bug = ".github/ISSUE_TEMPLATE/bug_report.yml";
		const feature = ".github/ISSUE_TEMPLATE/feature_request.yml";
		for (const path of [bug, feature]) {
			expect(read(path)).toMatch(/^name: /m);
			expect(read(path)).toMatch(/^body:/m);
		}
		expect(labelsOf(bug)).toEqual(["bug"]);
		expect(labelsOf(feature)).toEqual(["enhancement"]);
	});
});
