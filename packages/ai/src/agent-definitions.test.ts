import { describe, expect, it } from "vitest"
import { z } from "zod"
import { formatChange, toInputSchema } from "./agent-definitions.ts"

describe("formatChange", () => {
  it("keeps a value's newlines from faking a line of the approval", () => {
    expect(
      formatChange({
        changes: [{ field: "title", from: null, to: "A\nstatus: same" }],
        entity: "Post 7\n(no field changes)",
      })
    ).toBe('Post 7 (no field changes)\ntitle: (empty) → "A\\nstatus: same"')
  })

  it("escapes the line separators and bidi overrides JSON leaves raw", () => {
    expect(
      formatChange({
        changes: [{ field: "ti\u2028tle", from: "a\u2028b", to: "c\u202ed" }],
        entity: "Post\u202e 7",
      })
    ).toBe('Post  7\nti tle: "a\\u2028b" → "c\\u202ed"')
  })
})

describe("toInputSchema", () => {
  // AI SDK asks for draft-07, which keeps a schema's entries under
  // `definitions`, and the MCP SDK for draft 2020-12, under `$defs`.
  const jsonSchemaOf = (
    schema: object,
    target: "draft-07" | "draft-2020-12"
  ) => {
    const inputSchema = toInputSchema({ name: "list_posts", schema })
    return inputSchema["~standard"].jsonSchema.input({ target })
  }

  it("puts a schema with an id at the root, not a $ref to it", () => {
    // Zod writes the "~" of an id as `~0` in its `$ref`, and its "/" as `~1`.
    const filters = z
      .object({ status: z.string() })
      .meta({ id: "posts/~Filters" })

    const listed = jsonSchemaOf(filters, "draft-07")

    expect(listed).toMatchObject({
      properties: { status: { type: "string" } },
      type: "object",
    })
    // Nothing else points to the entry, so it isn't sent twice.
    expect(listed).not.toHaveProperty("$ref")
    expect(listed).not.toHaveProperty("definitions")
  })

  it.each([
    ["AI SDK", "draft-07"],
    ["the MCP SDK", "draft-2020-12"],
  ] as const)(
    "keeps the last description of a schema with an id, for %s",
    (_, target) => {
      // Draft-07 ignores the keys beside a `$ref`, so there Zod roots this
      // schema in an `allOf` that holds only the `$ref`.
      const post = z
        .object({ id: z.number() })
        .meta({ description: "A post", id: "Post" })
        .describe("The post to update")

      const listed = jsonSchemaOf(post, target)

      expect(listed).toMatchObject({
        description: "The post to update",
        properties: { id: { type: "number" } },
        type: "object",
      })
      expect(listed).not.toHaveProperty("allOf")
      expect(listed).not.toHaveProperty("$ref")
    }
  )

  it.each([
    ["AI SDK", "draft-07"],
    ["the MCP SDK", "draft-2020-12"],
  ] as const)(
    "puts a schema with two ids, or a lazy one, at the root too, for %s",
    (_, target) => {
      // Zod writes each id's entry as a `$ref` to the one before it.
      const post = z.object({ id: z.number() }).meta({ id: "Post" })
      const renamed = post.meta({ description: "The draft", id: "Draft" })
      const lazy = z.lazy(() => post).meta({ id: "LazyPost" })

      for (const schema of [renamed, lazy]) {
        const listed = jsonSchemaOf(schema, target)

        expect(listed).toMatchObject({
          properties: { id: { type: "number" } },
          type: "object",
        })
        expect(listed).not.toHaveProperty("allOf")
        expect(listed).not.toHaveProperty("$ref")
      }
      expect(jsonSchemaOf(renamed, target)).toMatchObject({
        description: "The draft",
      })
    }
  )

  it("keeps a recursive schema's entry under its id, which it still points to", () => {
    const node = z
      .object({
        get children() {
          return z.array(node).optional()
        },
        id: z.number(),
      })
      .meta({ id: "Node" })

    expect(jsonSchemaOf(node, "draft-2020-12")).toMatchObject({
      $defs: { Node: { type: "object" } },
      properties: { children: { items: { $ref: "#/$defs/Node" } } },
      type: "object",
    })
  })
})
