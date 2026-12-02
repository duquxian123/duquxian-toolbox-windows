import { lazy } from "react";
import type { PluginRendererModule } from "../../../renderer/src/plugin/types";
import { Icon } from "./icons";
import "./organizer.css";

const OrganizerPage = lazy(() =>
  import("./OrganizerPage").then((module) => ({
    default: module.OrganizerPage,
  }))
);

function OrganizerNavIcon({ size = 18 }: { size?: number }) {
  return <Icon name="folder-media" size={size} />;
}

export default {
  id: "organizer",
  Icon: OrganizerNavIcon,
  Page: OrganizerPage,
} satisfies PluginRendererModule;
