import { lazy } from "react";
import type { PluginRendererModule } from "../../../renderer/src/plugin/types";
import { Icon } from "./icons";
import "./battery.css";

const BatteryHubPage = lazy(() =>
  import("./BatteryHubPage").then((module) => ({
    default: module.BatteryHubPage,
  }))
);

function BatteryNavIcon({ size = 18 }: { size?: number }) {
  return <Icon name="battery" size={size} />;
}

export default {
  id: "battery",
  Icon: BatteryNavIcon,
  Page: BatteryHubPage,
} satisfies PluginRendererModule;
