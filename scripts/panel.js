import { MODULE_ID } from "./const.js";

const { ApplicationV2 } = foundry.applications.api;
const esc = v => foundry.utils.escapeHTML(String(v ?? ""));
const L = (k, d) => (d ? game.i18n.format(`VERKET_DICE.${k}`, d) : game.i18n.localize(`VERKET_DICE.${k}`));

/** Settings panel: link the Verket account, see owned skins, wear one. */
export class VerketDicePanel extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "verket-dice-panel",
    classes: ["verket-dice"],
    tag: "section",
    window: { title: "VERKET_DICE.Panel.Title", icon: "fa-solid fa-dice-d20", resizable: true },
    position: { width: 520, height: "auto" },
    actions: {
      link: VerketDicePanel.#onLink,
      unlink: VerketDicePanel.#onUnlink,
      refresh: VerketDicePanel.#onRefresh,
      wear: VerketDicePanel.#onWear,
      twenty: VerketDicePanel.#onTwenty
    }
  };

  get api() { return game.modules.get(MODULE_ID).api; }

  #busy = false;
  #error = "";

  async _prepareContext() {
    const status = this.api.status();
    const dice = await this.api.listDice({ all: true });
    return { status, dice, dsn: !!game.modules.get("dice-so-nice")?.active };
  }

  async _renderHTML({ status, dice, dsn }) {
    const member = status.member;
    const head = status.linked
      ? `<p class="vd-linked">${L("Panel.LinkedAs", { nick: esc(member?.nick || "?") })}</p>
         <div class="vd-row">
           <button type="button" data-action="refresh"><i class="fa-solid fa-rotate"></i> ${L("Panel.Refresh")}</button>
           <button type="button" data-action="unlink"><i class="fa-solid fa-link-slash"></i> ${L("Panel.Unlink")}</button>
         </div>`
      : `<p>${L("Panel.LinkHint")}</p>
         <div class="vd-row">
           <input type="text" name="code" placeholder="XXXX-XXXX" maxlength="9" autocomplete="off" spellcheck="false">
           <button type="button" data-action="link"><i class="fa-solid fa-link"></i> ${L("Panel.Link")}</button>
         </div>`;

    const notes = [];
    if (!dsn) notes.push(L("Panel.NoDsn"));
    if (status.linked && !status.siteServesDice) notes.push(L("Panel.SiteNoDice"));
    if (game.settings.get(MODULE_ID, "testCatalog")) notes.push(L("Panel.TestMode"));
    if (status.linked && status.error && status.checkedAt && !this.#error) notes.push(L("Panel.Stale"));
    if (this.#error) notes.push(`<span class="vd-error">${esc(this.#error)}</span>`);

    const cards = dice.length
      ? dice.map(s => `
        <li class="vd-die ${status.worn === s.id ? "worn" : ""} ${s.owned ? "" : "locked"}">
          <span class="vd-art">${s.preview
            ? `<img src="${esc(s.preview)}" alt="" loading="lazy">`
            : this.api.previewSvg(s)}</span>
          <span class="vd-name">${esc(s.name)}</span>
          <small>${status.siteWorn === s.id ? L("Panel.SiteWorn") : esc(s.id)}</small>
          ${s.owned
            ? `<button type="button" data-action="wear" data-id="${esc(s.id)}" ${status.worn === s.id ? "disabled" : ""}>
                 ${status.worn === s.id ? L("Panel.Worn") : L("Panel.Wear")}</button>`
            : `<small class="vd-lock"><i class="fa-solid fa-lock"></i> ${L("Panel.Locked")}</small>`}
          ${this.#twenty(s, status)}
        </li>`).join("")
      : `<li class="vd-empty">${L("Panel.Empty")}</li>`;

    const div = document.createElement("div");
    div.className = "vd-body";
    div.innerHTML = `${head}${notes.map(n => `<p class="vd-note">${n}</p>`).join("")}<ul class="vd-list">${cards}</ul>`;
    if (this.#busy) div.classList.add("busy");
    return div;
  }

  /** The Twenty line of a card: a switch on the worn die, a note on the others. */
  #twenty(s, status) {
    if (!s.owned || !this.api.hasTwenty(s.id)) return "";
    const hint = esc(L("Panel.TwentyHint"));
    if (status.worn !== s.id) return `<small class="vd-twenty" title="${hint}"><i class="fa-solid fa-star"></i> ${L("Panel.TwentyOwned")}</small>`;
    const on = status.twenty;
    return `<button type="button" class="vd-twenty ${on ? "on" : ""}" data-action="twenty" aria-pressed="${on}" title="${hint}">
              <i class="fa-${on ? "solid" : "regular"} fa-star"></i> ${on ? L("Panel.TwentyOn") : L("Panel.TwentyOff")}</button>`;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }

  async #run(fn) {
    if (this.#busy) return;
    this.#busy = true;
    this.#error = "";
    try { await fn(); }
    catch (err) {
      this.#error = ["bad_code", "code_required"].includes(err.code) ? L("Error.BadCode")
        : err.code === "too_many_keys" || err.status === 409 ? L("Error.TooManyKeys")
        : err.status === 401 ? L("Error.KeyDropped")
        : err.status === 429 ? L("Error.TooMany", { s: err.retryAfter || 60 })
        : err.status === 502 || err.status === 503 ? L("Error.Unavailable")
        : err.message;
      console.warn(`${MODULE_ID} |`, err);
    } finally {
      this.#busy = false;
      this.render();
    }
  }

  static #onLink() {
    const code = this.element.querySelector("input[name=code]")?.value ?? "";
    return this.#run(async () => {
      const m = await this.api.connect(code);
      ui.notifications.info(L("Panel.LinkedAs", { nick: m?.nick || "?" }));
    });
  }

  static #onUnlink() { return this.#run(() => this.api.disconnect()); }
  static #onRefresh() { return this.#run(() => this.api.refresh()); }

  static #onTwenty() {
    return this.#run(async () => {
      const on = await this.api.setTwenty(!this.api.status().twenty);
      ui.notifications.info(L(on ? "Panel.TwentyNowOn" : "Panel.TwentyNowOff"));
    });
  }

  static #onWear(event, target) {
    return this.#run(async () => {
      const skin = await this.api.wear(target.dataset.id);
      ui.notifications.info(L("Panel.WornNow", { name: skin.name }));
    });
  }
}
