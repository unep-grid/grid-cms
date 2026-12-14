import type {
  StoryWidget,
  StoryWidgetContext,
  StoryWidgetInstance,
} from "@fxi/projversor/story";
import type { LocalizedText } from "@fxi/story";
interface HomeText {
  locale: string;
  text(value: LocalizedText): string;
}
import { keyNumbers } from "./key-numbers";
import { logos } from "./logos";
import { ninoChart } from "./nino-chart";
import { ninoEvents } from "./nino-events";
import { walker3d } from "./walker3d/widget";

/**
 * What a widget gets: its config, the page text (with links), the signal
 * aborted on unmount, the overlay for dialogs, and the content root.
 */
export type WidgetContext = StoryWidgetContext<HomeText>;

/**
 * A mounted widget. `enter` runs each time its scene becomes active,
 * `leave` when it stops being so, `time` with the playhead (epoch ms) while
 * it is. A stage widget's `legend` keys the stage while its scene is on.
 */
export type WidgetInstance = StoryWidgetInstance;

/** Fills `host`; returns its instance, its cleanup, or nothing. */
export type Widget = StoryWidget<HomeText>;

/** Widgets of the site, by the `widget` name of a story block. */
export const WIDGETS: Readonly<Record<string, Widget>> = {
  "key-numbers": keyNumbers,
  logos,
  "nino-chart": ninoChart,
  "nino-events": ninoEvents,
  walker3d,
};
