"use client"

import { useSearchParams } from "next/navigation"
import type {
  inferParserType,
  Nullable,
  ParserMap,
  SetValues,
  SingleParser,
  UrlKeys,
  Values,
} from "nuqs"
import {
  createLoader,
  createParser,
  createSerializer,
  parseAsArrayOf,
  parseAsStringLiteral,
  useQueryStates,
} from "nuqs"
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react"

/**
 * nuqs' `parseAsArrayOf`, except that a list none of whose values parses
 * reads as absent, so it falls back to its default: an empty list would mean
 * "no filter". A list that lost only some values, say an enum value removed
 * since, keeps the others. An explicitly empty list (`?status=`) stays empty.
 */
export const parseAsListOf = <Item>(itemParser: SingleParser<Item>) => {
  const list = parseAsArrayOf(itemParser)
  return createParser({
    eq: list.eq,
    parse: (value) => {
      const items = list.parse(value)
      return value !== "" && items?.length === 0 ? null : items
    },
    serialize: list.serialize,
  })
}

/** A list of `values`, `defaultValue` when the URL has none. */
export const parseAsLiteralList = <Literal extends string>(
  values: readonly Literal[],
  defaultValue: Literal[] = []
) => parseAsListOf(parseAsStringLiteral(values)).withDefault(defaultValue)

type QueryStateParser = ParserMap[string]

/** A state's parser, or its URL key and parser when the URL names it apart. */
type QueryStateField =
  | QueryStateParser
  | readonly [urlKey: string, parser: QueryStateParser]

type FieldParsers<Fields extends Record<string, QueryStateField>> = {
  [Name in keyof Fields]: Fields[Name] extends readonly [
    string,
    infer Parser extends QueryStateParser,
  ]
    ? Parser
    : Extract<Fields[Name], QueryStateParser>
}

/** A page's query states, and the key local storage keeps them under. */
export type QueryStates<KeyMap extends ParserMap> = {
  key: string
  parsers: KeyMap
  urlKeys: UrlKeys<KeyMap>
}

/**
 * A page's query states for `useStoredQueryStates`, under `key`, which must be
 * unique within the app. Each field is a parser, or `[urlKey, parser]` when
 * the URL names it differently. Define it at module scope.
 */
export const defineQueryStates = <
  const Fields extends Record<string, QueryStateField>,
>(
  key: string,
  fields: Fields
): QueryStates<FieldParsers<Fields>> => {
  const entries = Object.entries(fields).map(
    ([name, field]) =>
      [name, Array.isArray(field) ? field : [name, field]] as const
  )
  return {
    key,
    parsers: Object.fromEntries(
      entries.map(([name, [, parser]]) => [name, parser])
    ) as FieldParsers<Fields>,
    urlKeys: Object.fromEntries(
      entries.flatMap(([name, [urlKey]]) =>
        urlKey === name ? [] : [[name, urlKey]]
      )
    ) as UrlKeys<FieldParsers<Fields>>,
  }
}

/**
 * Turns query states into what local storage keeps, their search string, and
 * back. Reading goes through the parsers, so a stored value that no longer
 * parses drops out as it would from the URL.
 */
export const createQueryStatesStorage = <KeyMap extends ParserMap>(
  parsers: KeyMap,
  urlKeys?: UrlKeys<KeyMap>
) => {
  const serialize = createSerializer(parsers, { urlKeys })
  const load = createLoader(parsers, { urlKeys })

  /** What to keep for `values`: their search string, empty at the defaults. */
  // `Values` and the serializer's input are the same type, which TypeScript
  // cannot tell while `KeyMap` is generic.
  const toStored = (values: Partial<Values<KeyMap>>) =>
    serialize(values as Partial<Nullable<inferParserType<KeyMap>>>)

  return {
    /** The values to put back, or `null` when what is kept is only defaults. */
    fromStored: (stored: string | null): Values<KeyMap> | null => {
      if (!stored) {
        return null
      }
      const values = load(stored) as Values<KeyMap>
      return toStored(values) === "" ? null : values
    },
    toStored,
  }
}

const readStorage = (key: string) => {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

const writeStorage = (key: string, search: string) => {
  try {
    if (search === "") {
      window.localStorage.removeItem(key)
    } else {
      window.localStorage.setItem(key, search)
    }
  } catch {
    // Blocked or full storage: the URL still holds the choice.
  }
}

/* Storage is read on each render; the setter's URL change is what re-renders. */
const subscribeToNothing = () => () => undefined

/**
 * nuqs' `useQueryStates`, whose last choice local storage keeps under
 * `storageKey`. The URL wins, so a link or the back button shows what it
 * holds, even a default it spells out (`?test=false`). A URL with none of
 * these states, such as a page reached from the sidebar, gets the stored ones
 * back: on its first render after client navigation, and right after
 * hydration on a full load. Every change made through the setter is kept. Pass
 * a key per signed-in user, so a choice never follows the browser to the next
 * account, and `undefined` while no one is signed in, which keeps nothing.
 *
 * `queryStates` comes from `defineQueryStates`, at module scope: it is read on
 * the first render only.
 */
export const useStoredQueryStates = <KeyMap extends ParserMap>(
  storageKey: string | undefined,
  { parsers, urlKeys }: Omit<QueryStates<KeyMap>, "key">
) => {
  const [storage] = useState(() => createQueryStatesStorage(parsers, urlKeys))
  const [values, setQueryStates] = useQueryStates(parsers, { urlKeys })
  const searchParams = useSearchParams()
  const isInUrl = Object.keys(parsers).some((key) =>
    searchParams.has(urlKeys[key] ?? key)
  )
  // `null` on the server and while hydrating, so both render the URL's states.
  const stored = useSyncExternalStore(
    subscribeToNothing,
    () => (storageKey === undefined ? null : readStorage(storageKey)),
    () => null
  )
  const restored = useMemo(
    () => (isInUrl ? null : storage.fromStored(stored)),
    [isInUrl, storage, stored]
  )

  useEffect(() => {
    if (!restored) {
      return
    }
    // In a task of its own: nuqs drops the URL updates queued before the
    // navigation that mounted the page writes its own history entry.
    const timeout = setTimeout(() => setQueryStates(restored))
    return () => clearTimeout(timeout)
  }, [restored, setQueryStates])

  const setValues = useCallback<SetValues<KeyMap>>(
    (update, options) =>
      setQueryStates((previous) => {
        const patch = typeof update === "function" ? update(previous) : update
        if (storageKey !== undefined) {
          // `undefined` keeps a state as it is, and `null` resets them all.
          const changed = Object.fromEntries(
            Object.entries(patch ?? {}).filter(
              ([, value]) => value !== undefined
            )
          )
          const next = patch === null ? {} : { ...previous, ...changed }
          writeStorage(storageKey, storage.toStored(next))
        }
        return patch
      }, options),
    [setQueryStates, storage, storageKey]
  )

  return [restored ?? values, setValues] as const
}
