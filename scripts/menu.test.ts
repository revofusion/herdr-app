import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

type Rendered = { children: unknown[] };
type Element = { readonly node: Rendered; [method: string]: unknown };

// Records rendered text only, without running input callbacks or native GPUI layout.
function element(): Element {
  const node: Rendered = { children: [] };
  // A Proxy stands in for every builder method; GPUI's real element type isn't available here.
  const el = new Proxy(node, { get: (_, method) => {
    if (method === "node") return node;
    return (...args: unknown[]) => {
      // Read through the Proxy's get trap: an `in` check sees only the bare target.
      const rendered = (child: unknown) => (child && typeof child === "object" ? (child as { node?: unknown }).node ?? child : child);
      if (method === "child") node.children.push(rendered(args[0]));
      if (method === "children" && Array.isArray(args[0])) node.children.push(...args[0].map(rendered));
      if (method === "when" && args[0] && typeof args[1] === "function") args[1](el);
      return el;
    };
  } }) as unknown as Element;
  return el;
}
function textOf(node: unknown): string {
  if (typeof node === "string") return node;
  return node && typeof node === "object" && "children" in node && Array.isArray(node.children) ? node.children.map(textOf).join(" ") : "";
}

const source = (await readFile(new URL("../defaults/mods/menu/main.js", import.meta.url), "utf8"))
  .replace(/^import .*;\n/gm, "").replace("export default class Menu", "class Menu");

// Opens the pane menu on p1 and returns its text and what each item runs.
function paneMenu(tabs: { id: string; name: string; named: boolean; panes: number }[], panes: { pane: string; tab: string }[]) {
  const runs: unknown[][] = [];
  const globals = {
    View: class {}, div: element, svg: element, v_flex: element, h_flex: element,
    run: (...args: unknown[]) => runs.push(args), closeOverlay: () => {}, openOverlay: () => {},
    props: () => ({ tab: "pane", target: { pane: "p1", terminal: "t1" } }),
    theme: () => ({}), keys: () => [], exec: async () => ({ code: 1 }),
    terminals: () => [{ address: "t1" }], spaces: () => [{ id: "s1", tabs }], panes: () => panes,
  };
  const Menu = new Function(...Object.keys(globals), `${source}; return Menu;`)(...Object.values(globals));
  const menu = new Menu();
  menu.init({}, { focus_handle: () => ({ focus() {} }), spawn() {} });
  const text = textOf(menu.render({ notify() {} }).node);
  for (let i = 0; i < 16; i++) menu.choose(i, { notify() {} });
  return { text, moves: runs.filter(([name]) => name === "pane.move") };
}

test("the pane menu sends a pane to each other tab of its space, never its own", () => {
  const { text, moves } = paneMenu(
    [{ id: "tb1", name: "spark", named: true, panes: 2 }, { id: "tb2", name: "2", named: false, panes: 1 }, { id: "tb3", name: "logs", named: true, panes: 1 }],
    [{ pane: "p1", tab: "tb1" }, { pane: "p2", tab: "tb1" }, { pane: "p3", tab: "tb2" }, { pane: "p4", tab: "tb3" }],
  );
  expect(text).toContain("Send to tab 2");
  expect(text).toContain("Send to logs");
  expect(text).not.toContain("Send to spark");
  expect(text).not.toContain("Send to new tab");
  expect(moves).toEqual([["pane.move", { pane: "p1", tab: "tb2" }], ["pane.move", { pane: "p1", tab: "tb3" }]]);
});

test("with no other tab the pane menu offers a new tab, unless the pane is alone", () => {
  const split = paneMenu([{ id: "tb1", name: "spark", named: true, panes: 2 }], [{ pane: "p1", tab: "tb1" }, { pane: "p2", tab: "tb1" }]);
  expect(split.text).toContain("Send to new tab");
  expect(split.moves).toEqual([["pane.move", { pane: "p1" }]]);
  const alone = paneMenu([{ id: "tb1", name: "spark", named: true, panes: 1 }], [{ pane: "p1", tab: "tb1" }]);
  expect(alone.text).not.toContain("Send to");
  expect(alone.moves).toEqual([]);
});
