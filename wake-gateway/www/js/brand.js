// Wake wordmark: the mascot plus the name.
import { h } from "./ui.js?v=4.3";

export function logo(size = "md") {
  return h("div", { class: `logo ${size}` },
    h("img", { src: "img/wake-mascot.png", alt: "" }),
    h("span", { class: "logo-word" }, "Wake"));
}
