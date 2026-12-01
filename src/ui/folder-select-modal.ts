import { type App, Modal, type TFolder } from "obsidian";
import { matchesImageFilter } from "./image-select-modal";

// Vault のフォルダを1つ選ぶモーダル。行をクリックするとそのフォルダが選ばれる
export class FolderSelectModal extends Modal {
	private onChoose: (folder: TFolder) => void;
	private registeredPaths: Set<string>;

	constructor(
		app: App,
		onChoose: (folder: TFolder) => void,
		registeredPaths: string[] = [],
	) {
		super(app);
		this.onChoose = onChoose;
		this.registeredPaths = new Set(registeredPaths);
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("h2", { text: "Select a folder" });

		// ルートフォルダは Vault 全体を読むことになるため選択肢から外す
		const folders = this.app.vault
			.getAllFolders()
			.filter((folder) => !folder.isRoot())
			.sort((a, b) => a.path.localeCompare(b.path));

		const searchInput = contentEl.createEl("input", {
			type: "search",
			cls: "background-slideshow-select-search",
			attr: { placeholder: "Filter by path" },
		});

		const listContainer = contentEl.createDiv({
			cls: "background-slideshow-select-list",
		});

		const rows: { folder: TFolder; itemEl: HTMLElement }[] = [];

		folders.forEach((folder) => {
			const isRegistered = this.registeredPaths.has(folder.path);
			const itemEl = listContainer.createDiv({
				cls: isRegistered
					? "background-slideshow-select-item is-registered"
					: "background-slideshow-select-item",
			});

			itemEl.createSpan({ text: folder.path });
			if (isRegistered) {
				// 登録済みのフォルダは選べないようにして、重複登録を防ぐ
				itemEl.createSpan({
					text: "Already added",
					cls: "background-slideshow-select-registered",
				});
			} else {
				itemEl.addEventListener("click", () => {
					this.onChoose(folder);
					this.close();
				});
			}
			rows.push({ folder, itemEl });
		});

		// 絞り込みは表示を切り替えるだけ
		searchInput.addEventListener("input", () => {
			const query = searchInput.value;
			for (const { folder, itemEl } of rows) {
				itemEl.toggle(matchesImageFilter(folder.path, query));
			}
		});

		const buttonContainer = contentEl.createDiv({
			cls: "background-slideshow-modal-buttons",
		});

		const cancelButton = buttonContainer.createEl("button", { text: "Cancel" });
		cancelButton.addEventListener("click", () => this.close());
	}

	onClose() {
		this.contentEl.empty();
	}
}
