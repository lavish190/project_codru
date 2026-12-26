// The Explorer's page, loaded ahead (useExplorerReady in library.ts) so that it opens at once.
// React's lazy alone shows the loading screen for 0.3 seconds the first time a page opens, even
// when nothing is left to load.
import { lazy, useState, type ComponentType } from "react";
import type { UserData } from "../../App";

interface Props { userData: UserData }

let ready: ComponentType<Props> | null = null;
export const loadExplorer = async () => {
  const page = await import("../SyllabusExplorer");
  ready = page.default;
  return page;
};
const Later = lazy(loadExplorer);

export const SyllabusExplorer = (props: Props) => {
  const [Page] = useState<ComponentType<Props>>(() => ready || Later);
  return <Page {...props} />;
};
