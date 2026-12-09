import type {
  inferParserType,
  Nullable,
  ParserMap,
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
} from "nuqs/server"

/**
 * nuqs' `parseAsArrayOf`, except that a list none of whose values parses
 * reads as absent, so it falls back to its default: an empty list would mean
 * "no filter". A list that lost only some values, say an enum value removed
 * since, keeps the others. An explicitly empty list (`?status=`) stays empty.
 */
export const parseAsListOf = <Item>(
  itemParser: SingleParser<Item>,
  separator = ","
) => {
  const list = parseAsArrayOf(itemParser, separator)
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
