import { useCombobox } from "downshift";
import { useState } from "react";
import { exact, type Option, search } from "./search";
import { Spinner } from "./Spinner";

const LIMIT = 50;

interface Props {
  label: string;
  hideLabel?: boolean;
  text: string;
  options: Option[];
  onText: (text: string) => void;
  placeholder?: string;
  invalid?: boolean;
  /** The options are still being read. */
  loading?: boolean;
  /** Shown in the list when nothing matches. */
  empty?: string;
}

/** A text box with a searchable list. Free text stays: the list only helps. */
export function Picker(props: Props) {
  const { text, options, onText, loading } = props;
  const empty = loading ? "Loading…" : props.empty;
  // Until the user types, opening the list shows everything.
  const [typing, setTyping] = useState(false);
  const found = typing ? search(options, text) : options;
  const items = found.slice(0, LIMIT);

  const types = useCombobox.stateChangeTypes;
  const combobox = useCombobox<Option>({
    items,
    inputValue: text,
    // The text is the whole state. Downshift would otherwise rewrite it from its own idea of a
    // selected item, wiping what is typed after a choice: one key for all items stops that.
    selectedItem: null,
    itemToKey: () => null,
    itemToString: (option) => option?.value ?? "",
    onInputValueChange: ({ inputValue, type }) => {
      setTyping(type === types.InputChange);
      onText(inputValue);
    },
    onIsOpenChange: ({ isOpen }) => {
      if (!isOpen) setTyping(false);
    },
    stateReducer: (state, { type, changes }) => {
      // Enter takes the best match.
      if (type === types.InputChange) return { ...changes, highlightedIndex: 0 };
      // Leaving the box picks nothing; only a name typed in full becomes its API name.
      if (type === types.InputBlur) {
        const named = exact(options, state.inputValue);
        return { ...changes, inputValue: named?.value ?? state.inputValue };
      }
      return changes;
    },
  });
  const { isOpen, highlightedIndex, getLabelProps, getInputProps, getMenuProps, getItemProps } =
    combobox;

  return (
    <div className="picker">
      <label {...getLabelProps()} className={props.hideLabel ? "sr-only" : "muted"}>
        {props.label} {loading && <Spinner />}
      </label>
      <input
        {...getInputProps()}
        placeholder={props.placeholder}
        aria-invalid={props.invalid}
        spellCheck={false}
      />
      <ul {...getMenuProps()} className="menu" hidden={!isOpen || (!items.length && !empty)}>
        {isOpen &&
          items.map((option, index) => (
            <li
              key={option.value}
              {...getItemProps({ item: option, index })}
              data-active={highlightedIndex === index || undefined}
            >
              {option.label}
              <span>{option.value}</span>
            </li>
          ))}
        {isOpen && !items.length && <li className="muted">{empty}</li>}
        {isOpen && found.length > LIMIT && (
          <li className="muted">{found.length - LIMIT} more. Type to narrow the list.</li>
        )}
      </ul>
    </div>
  );
}
