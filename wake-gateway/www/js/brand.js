// Wake wordmark: the mascot plus the name.
import { h } from "./ui.js?v=4.4.2";

export function logo(size = "md") {
  return h("div", { class: `logo ${size}` },
    h("img", { src: "img/wake.svg", alt: "" }),
    h("span", { class: "logo-word" }, "Wake"));
}
