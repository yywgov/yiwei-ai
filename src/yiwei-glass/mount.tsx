// 一维AI 玻璃岛挂载点：把 React 岛挂到 body 级 overlay（#yiwei-glass-root），
// 与 main.ts 的 #app 平行，main.ts 的 render() 重渲染不会把它冲掉。
// 重复打开直接返回（幂等），关闭时卸载并恢复 body 滚动。
import { createRoot, type Root } from "react-dom/client";
import YiweiGlassApp from "./App";
import "./glass.css";
import type { YiweiGlassBridge } from "./bridge";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

export function mountYiweiGlass(bridge: YiweiGlassBridge): void {
  if (root) return;
  host = document.createElement("div");
  host.id = "yiwei-glass-root";
  document.body.appendChild(host);
  document.body.style.overflow = "hidden";
  root = createRoot(host);
  root.render(<YiweiGlassApp bridge={bridge} onClose={unmountYiweiGlass} />);
}

export function unmountYiweiGlass(): void {
  if (root) {
    root.unmount();
    root = null;
  }
  if (host) {
    host.remove();
    host = null;
  }
  document.body.style.overflow = "";
}
