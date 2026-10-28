import type { Metadata } from "next"
import Link from "next/link"

import { CodeBlock } from "@/components/developers/code-block"
import { BRAND_NAME } from "@/lib/brand"
import { MCP_ENDPOINT_URL } from "@/lib/mcp/public"

export const metadata: Metadata = {
  title: "Use Artifix in your AI assistant",
  description: `Connect Claude Code, Claude Desktop or Cursor to ${BRAND_NAME} over MCP and generate images, videos and audio from your assistant.`,
}

const KEY = "afx_your_key_here"

const CLAUDE_CODE = `claude mcp add --transport http artifix ${MCP_ENDPOINT_URL} \\
  --header "Authorization: Bearer ${KEY}"`

const CLAUDE_CODE_PROJECT = `{
  "mcpServers": {
    "artifix": {
      "type": "http",
      "url": "${MCP_ENDPOINT_URL}",
      "headers": {
        "Authorization": "Bearer \${ARTIFIX_API_KEY}"
      }
    }
  }
}`

const CURSOR = `{
  "mcpServers": {
    "artifix": {
      "url": "${MCP_ENDPOINT_URL}",
      "headers": {
        "Authorization": "Bearer \${env:ARTIFIX_API_KEY}"
      }
    }
  }
}`

const TOOLS = [
  ["list_models", "the models that run from a prompt, with their settings"],
  ["estimate_cost", "the price of a run in credits, before you start it"],
  ["generate", "starts an image, video or audio generation"],
  ["get_generation", "a run's status, and its result link when it's done"],
  ["list_generations", "your recent generations"],
  ["get_balance", "your credits, and the key's monthly cap"],
] as const

/**
 * /developers (decision 13.73): how to use Artifix from an AI assistant
 * over MCP. Each client's setup follows its own documentation (Claude Code
 * `claude mcp add --transport http … --header`, Claude Desktop custom
 * connectors with request headers, Cursor `mcp.json` with `url` and
 * `headers`).
 */
export default function DevelopersPage() {
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-10 px-4 py-10 md:py-16">
      <header className="flex flex-col gap-3">
        <h1 className="font-heading text-[32px] leading-10 font-bold tracking-[-0.03em] uppercase md:text-[44px] md:leading-[52px]">
          Use {BRAND_NAME} in your AI assistant
        </h1>
        <p className="text-q-body-md-regular text-q-text-secondary">
          {BRAND_NAME} has an MCP server, so assistants that speak the Model
          Context Protocol can generate with your account: ask Claude or Cursor
          for &ldquo;a 16:9 product shot of a red sneaker&rdquo; and it picks a
          model, quotes the price, starts the run and hands you the link when
          it&apos;s ready.
        </p>
      </header>

      <section aria-labelledby="how" className="flex flex-col gap-3">
        <h2 id="how" className="text-xl font-semibold">
          How it works
        </h2>
        <ul className="list-disc space-y-1.5 pl-5 text-q-text-secondary">
          <li>
            Generations cost credits exactly like on the website, at the same
            prices, and failed or blocked runs are refunded the same way. They
            appear in your library next to the ones you make on the site.
          </li>
          <li>
            Each assistant connects with a personal API key. You can give a key
            a monthly credit cap, see when it was last used, and revoke it at
            any time.
          </li>
          <li>
            This first version works from text prompts. Models that need an
            uploaded image or video stay on the website for now.
          </li>
        </ul>
        <p className="text-q-text-secondary">The tools your assistant gets:</p>
        <ul className="flex flex-col gap-1.5 text-q-text-secondary">
          {TOOLS.map(([name, text]) => (
            <li key={name}>
              <code className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[13px] text-foreground">
                {name}
              </code>{" "}
              {text}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="key" className="flex flex-col gap-3">
        <h2 id="key" className="text-xl font-semibold">
          1. Create an API key
        </h2>
        <p className="text-q-text-secondary">
          Sign in and open{" "}
          <Link
            href="/account/api-keys"
            className="text-primary underline-offset-4 hover:underline"
          >
            Account → API keys
          </Link>
          . Name the key after the assistant that will use it, set a monthly cap
          if you want one, and copy the key: it starts with{" "}
          <code className="font-mono text-[13px]">afx_</code> and is shown only
          once. Anyone who has it can spend your credits, so keep it out of
          shared files and repositories.
        </p>
      </section>

      <section aria-labelledby="connect" className="flex flex-col gap-6">
        <h2 id="connect" className="text-xl font-semibold">
          2. Connect your assistant
        </h2>
        <p className="-mt-3 text-q-text-secondary">
          The server address is{" "}
          <code className="font-mono text-[13px] break-all">
            {MCP_ENDPOINT_URL}
          </code>
          . Replace <code className="font-mono text-[13px]">{KEY}</code> with
          your key.
        </p>

        <div className="flex flex-col gap-3">
          <h3 className="text-lg font-semibold">Claude Code</h3>
          <p className="text-q-text-secondary">Run this in a terminal:</p>
          <CodeBlock code={CLAUDE_CODE} label="the Claude Code command" />
          <p className="text-q-text-secondary">
            Add <code className="font-mono text-[13px]">--scope user</code> to
            use it in every project. Then run{" "}
            <code className="font-mono text-[13px]">/mcp</code> in Claude Code
            to check that &ldquo;artifix&rdquo; is connected. To share the setup
            with a project without sharing your key, put this in the
            project&apos;s{" "}
            <code className="font-mono text-[13px]">.mcp.json</code> and set{" "}
            <code className="font-mono text-[13px]">ARTIFIX_API_KEY</code> in
            your environment:
          </p>
          <CodeBlock code={CLAUDE_CODE_PROJECT} label="the .mcp.json entry" />
        </div>

        <div className="flex flex-col gap-3">
          <h3 className="text-lg font-semibold">
            Claude Desktop and claude.ai
          </h3>
          <ol className="list-decimal space-y-1.5 pl-5 text-q-text-secondary">
            <li>
              Open <strong>Customize → Connectors</strong>, click{" "}
              <strong>+ Add</strong>, then <strong>Add custom connector</strong>
              .
            </li>
            <li>Name it {BRAND_NAME} and enter the server address above.</li>
            <li>
              Under <strong>Request headers</strong>, add a header named{" "}
              <code className="font-mono text-[13px]">Authorization</code> with
              the value{" "}
              <code className="font-mono text-[13px] break-all">
                Bearer {KEY}
              </code>{" "}
              (the word Bearer, a space, then your key), then click{" "}
              <strong>Add</strong>.
            </li>
          </ol>
          <p className="text-q-text-secondary">
            Remote connectors are set up in your Claude account, so they also
            work on claude.ai. If you don&apos;t see Request headers in the
            dialog, your Claude account doesn&apos;t offer them yet; use Claude
            Code or Cursor instead.
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <h3 className="text-lg font-semibold">Cursor</h3>
          <p className="text-q-text-secondary">
            Add this to{" "}
            <code className="font-mono text-[13px]">~/.cursor/mcp.json</code>{" "}
            (every project) or{" "}
            <code className="font-mono text-[13px]">.cursor/mcp.json</code> in a
            project, and set{" "}
            <code className="font-mono text-[13px]">ARTIFIX_API_KEY</code> in
            your shell profile or system environment:
          </p>
          <CodeBlock code={CURSOR} label="the Cursor mcp.json entry" />
        </div>
      </section>

      <section aria-labelledby="use" className="flex flex-col gap-3">
        <h2 id="use" className="text-xl font-semibold">
          3. Ask for something
        </h2>
        <p className="text-q-text-secondary">
          For example: &ldquo;Using {BRAND_NAME}, make a 5-second video of waves
          at sunset. Tell me the price first.&rdquo; Videos take a few minutes;
          the assistant checks back until the result is ready. Your assistant
          may ask you to approve each tool call, which is a good habit for
          anything that spends credits.
        </p>
        <p className="text-q-text-secondary">
          Questions or problems? See{" "}
          <Link
            href="/support"
            className="text-primary underline-offset-4 hover:underline"
          >
            Help and support
          </Link>
          .
        </p>
      </section>
    </div>
  )
}
