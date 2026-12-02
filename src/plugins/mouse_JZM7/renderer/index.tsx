import type { PluginRendererModule } from "../../../renderer/src/plugin/types";
import { Jzm7Page } from "./Jzm7Page";
import { MouseIcon } from "./icons";
import "./mouse.css";

function MouseNavIcon({ size = 18 }: { size?: number }) {
  return <MouseIcon size={size} />;
}

export default {
  id: "mouse_JZM7",
  Icon: MouseNavIcon,
  Page: Jzm7Page,
} satisfies PluginRendererModule;
