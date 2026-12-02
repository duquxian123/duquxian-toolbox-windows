import { lazy } from "react";
import type { PluginRendererModule } from "../../../renderer/src/plugin/types";
import { MouseIcon } from "./icons";
import "./mouse.css";
import "./mouse-feedback.css";

const Jzm7Page = lazy(() =>
  import("./Jzm7Page").then((module) => ({
    default: module.Jzm7Page,
  }))
);

function MouseNavIcon({ size = 18 }: { size?: number }) {
  return <MouseIcon size={size} />;
}

export default {
  id: "mouse_JZM7",
  Icon: MouseNavIcon,
  Page: Jzm7Page,
} satisfies PluginRendererModule;
