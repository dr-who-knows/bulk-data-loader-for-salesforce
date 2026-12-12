import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  type Completion,
  type CompletionContext,
  completionKeymap,
  startCompletion,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { EditorState, Prec, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  placeholder,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { useEffect, useRef } from "react";
import type { Schema } from "../salesforce/schema";
import { isDateLiteral, type Suggestion, suggest, tokenize } from "./soql";

interface Props {
  schema: Schema;
  onChange: (query: string) => void;
  /** Cmd/Ctrl+Enter, with the text as it is now: the page may not have caught up yet. */
  onPreview: (query: string) => void;
}

const marks = {
  keyword: Decoration.mark({ class: "soql-keyword" }),
  string: Decoration.mark({ class: "soql-string" }),
  value: Decoration.mark({ class: "soql-value" }),
};

function colour(view: EditorView): DecorationSet {
  const ranges = new RangeSetBuilder<Decoration>();
  const tokens = tokenize(view.state.doc.toString());
  tokens.forEach((token, i) => {
    const called = token.type === "word" && tokens[i + 1]?.text === "(";
    let mark;
    if (token.type === "keyword" || called) mark = marks.keyword;
    else if (token.type === "string") mark = marks.string;
    else if (token.type === "number" || isDateLiteral(token.text)) mark = marks.value;
    if (mark) ranges.add(token.from, token.to, mark);
  });
  return ranges.finish();
}

const highlighting = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = colour(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged) this.decorations = colour(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/**
 * Typing over a selection is done by the editor, not by the browser: Chrome's
 * own editing would add `style` attributes, which the security policy refuses.
 */
const typeOverSelection = EditorView.domEventHandlers({
  beforeinput(event, view) {
    const { from, to, empty } = view.state.selection.main;
    const text = event.data;
    if (event.inputType !== "insertText" || !text || empty) return false;
    event.preventDefault();
    const insert = () =>
      view.state.update(view.state.replaceSelection(text), {
        userEvent: "input.type",
        scrollIntoView: true,
      });
    // Others first, such as the one that puts brackets around the selection.
    const handlers = view.state.facet(EditorView.inputHandler);
    if (!handlers.some((handle) => handle(view, from, to, text, insert))) view.dispatch(insert());
    return true;
  },
});

/** Colours come from the palette: custom properties reach into the shadow root. */
const theme = EditorView.theme({
  "&": {
    background: "var(--card)",
    color: "var(--ink)",
    border: "1px solid var(--line)",
    borderRadius: "6px",
    height: "100%",
    boxSizing: "border-box",
  },
  "&.cm-focused": { outline: "2px solid var(--link)", outlineOffset: "1px" },
  ".cm-scroller": {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    fontSize: "0.93rem",
    lineHeight: "1.55",
  },
  ".cm-content": { padding: "8px 4px", caretColor: "var(--ink)" },
  ".cm-placeholder": { color: "var(--muted)" },
  ".soql-keyword": { color: "var(--link)", fontWeight: "700" },
  ".soql-string": { color: "var(--good)" },
  ".soql-value": { color: "var(--warn)" },
  ".cm-tooltip": {
    background: "var(--card)",
    color: "var(--ink)",
    border: "1px solid var(--line)",
    borderRadius: "6px",
    boxShadow: "0 8px 24px #0004",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { maxHeight: "15rem", minWidth: "18rem" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "2px 8px", lineHeight: "1.55" },
  ".cm-tooltip-autocomplete ul li[aria-selected]": {
    background: "var(--accent)",
    color: "var(--on-accent)",
  },
  ".cm-completionDetail": {
    float: "right",
    marginLeft: "1.5rem",
    fontStyle: "normal",
    opacity: "0.75",
  },
});

const BOOST = { field: 2, lookup: 1, object: 1, value: 1, keyword: 0, subquery: 0 };

function asCompletion(suggestion: Suggestion, index: number): Completion {
  const { label, detail, kind } = suggestion;
  const insert = suggestion.insert ?? label;
  const completion: Completion = { label, detail, boost: BOOST[kind], apply: insert };
  // Values keep the order given, the most used first; names go by the alphabet.
  if (kind === "value") completion.sortText = String(index).padStart(3, "0");
  if (kind === "lookup" || kind === "subquery") {
    completion.apply = (view, _completion, from, to) => {
      // Inside "(SELECT … )" the next thing to choose is what follows FROM.
      const cursor = from + insert.length - (kind === "subquery" ? 1 : 0);
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: cursor },
        userEvent: "input.complete",
      });
      startCompletion(view);
    };
  }
  return completion;
}

/**
 * The query box. It lives in a shadow root because CodeMirror adds its styles
 * at run time, which the extension's content security policy allows only there.
 */
export function SoqlEditor(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    const shadow = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: "open" });
    const complete = async (context: CompletionContext) => {
      const found = await suggest(
        context.state.doc.toString(),
        context.pos,
        latest.current.schema,
        context.explicit,
      ).catch(() => null); // Without the schema there is simply nothing to offer.
      return found && !context.aborted
        ? { from: found.from, options: found.options.map(asCompletion) }
        : null;
    };
    const view = new EditorView({
      root: shadow,
      parent: shadow,
      state: EditorState.create({
        extensions: [
          Prec.highest(
            keymap.of([
              {
                key: "Mod-Enter",
                run: (view) => {
                  latest.current.onPreview(view.state.doc.toString());
                  return true;
                },
              },
              { key: "Tab", run: acceptCompletion },
            ]),
          ),
          history(),
          closeBrackets(),
          autocompletion({ override: [complete], icons: false }),
          keymap.of([...closeBracketsKeymap, ...completionKeymap, ...historyKeymap, ...defaultKeymap]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": "SOQL query", spellcheck: "false" }),
          placeholder("SELECT Id, Name FROM Account"),
          typeOverSelection,
          highlighting,
          theme,
          EditorView.updateListener.of((update) => {
            if (update.docChanged) latest.current.onChange(update.state.doc.toString());
          }),
        ],
      }),
    });
    return () => view.destroy();
  }, []);

  return <div ref={host} />;
}
