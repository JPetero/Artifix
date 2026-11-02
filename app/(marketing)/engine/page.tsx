import type { Metadata } from "next"
import Link from "next/link"

import { CodeBlock } from "@/components/developers/code-block"
import { BRAND_NAME } from "@/lib/brand"
import {
  ENGINE_NOTEBOOK_PATH,
  ENGINE_SCRIPT_PATH,
  ENGINE_SITE_ORIGIN,
} from "@/lib/engines/public"

export const metadata: Metadata = {
  title: "Free engine",
  description: `Run ${BRAND_NAME}'s free engine on your own PC, a rented RunPod GPU or Google Colab, and generate without credits.`,
}

const RUNPOD_COMMAND = `curl -fsSL ${ENGINE_SITE_ORIGIN}${ENGINE_SCRIPT_PATH} -o /workspace/artifix-engine.sh
ARTIFIX_MODELS=all bash /workspace/artifix-engine.sh`

/**
 * /engine (decision 13.83): where the free "Your PC" engine (decision
 * 13.81) can run. A Windows PC with the installer; a rented RunPod GPU pod
 * with our setup script (its https proxy address goes into Artifix); or a
 * paid Google Colab runtime with our notebook and a Cloudflare quick
 * tunnel. Every route runs the same open models and only answers this site.
 */
export default function EnginePage() {
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-10 px-4 py-10 md:py-16">
      <header className="flex flex-col gap-3">
        <h1 className="font-heading text-[32px] leading-10 font-bold tracking-[-0.03em] uppercase md:text-[44px] md:leading-[52px]">
          The free engine
        </h1>
        <p className="text-q-body-md-regular text-q-text-secondary">
          On the Cast and film pages you can choose <strong>Your PC</strong>{" "}
          instead of Artifix cloud. Pictures and clips are then made by open
          models on a computer you control, and no credits are used. That
          computer can be your own PC, or a graphics card you rent by the hour.
        </p>
      </header>

      <section aria-labelledby="choose" className="flex flex-col gap-3">
        <h2 id="choose" className="text-xl font-semibold">
          Which one is for you?
        </h2>
        <ul className="list-disc space-y-1.5 pl-5 text-q-text-secondary">
          <li>
            <strong>Your own PC</strong>: free. Needs Windows, an NVIDIA
            graphics card (8 GB or more) and about 100 GB of free disk.
          </li>
          <li>
            <strong>RunPod</strong>: from about $0.20–0.70 an hour while it
            runs, paid to RunPod. Best if your computer is not strong enough.
            Models stay on a RunPod volume, so later starts are quick.
          </li>
          <li>
            <strong>Google Colab</strong>: needs a paid Colab plan (Pro or
            compute units). Good for a session now and then; models download
            again every time.
          </li>
        </ul>
        <p className="text-q-text-secondary">
          The engine uses Z-Image for new pictures, Qwen Image Edit to keep a
          face from one reference, and Wan 2.2 for clips. Artifix cloud models
          follow references more closely; the engine is the free choice.
        </p>
      </section>

      <section aria-labelledby="pc" className="flex flex-col gap-3">
        <h2 id="pc" className="text-xl font-semibold">
          On your own PC
        </h2>
        <ol className="list-decimal space-y-1.5 pl-5 text-q-text-secondary">
          <li>
            Run the Artifix installer (ArtifixSetup.cmd) and let it finish.
          </li>
          <li>
            Double-click <strong>Start-Artifix-Engine.cmd</strong> in the
            Artifix folder and leave its window open.
          </li>
          <li>
            On a Cast or film page choose <strong>Your PC</strong>, keep the
            address{" "}
            <code className="font-mono text-[13px]">http://127.0.0.1:8188</code>{" "}
            and press <strong>Test connection</strong>. If your browser asks to
            allow access to devices on your local network, choose{" "}
            <strong>Allow</strong>.
          </li>
        </ol>
        <p className="text-q-text-secondary">
          Want to work in ComfyUI yourself? The installer adds our{" "}
          <Link href="/workflows" className="underline underline-offset-2">
            ready-made workflows
          </Link>{" "}
          under Workflows → Artifix.
        </p>
      </section>

      <section aria-labelledby="runpod" className="flex flex-col gap-3">
        <h2 id="runpod" className="text-xl font-semibold">
          On a rented RunPod GPU
        </h2>
        <ol className="list-decimal space-y-1.5 pl-5 text-q-text-secondary">
          <li>Create an account at runpod.io and add a little credit.</li>
          <li>
            Deploy a <strong>GPU Pod</strong> with the{" "}
            <strong>RunPod PyTorch</strong> template. An RTX 4090 or L40S is a
            good choice. Give it a <strong>volume of 100 GB</strong> mounted at{" "}
            <code className="font-mono text-[13px]">/workspace</code>, and under
            exposed HTTP ports add <strong>8188</strong>.
          </li>
          <li>
            Open the pod&apos;s <strong>Web Terminal</strong> and run:
          </li>
        </ol>
        <CodeBlock code={RUNPOD_COMMAND} label="the RunPod setup command" />
        <ol
          start={4}
          className="list-decimal space-y-1.5 pl-5 text-q-text-secondary"
        >
          <li>
            Wait for &ldquo;Starting the Artifix engine&rdquo;. The first time,
            the models download (about 70 GB). Use{" "}
            <code className="font-mono text-[13px]">ARTIFIX_MODELS=video</code>{" "}
            or <code className="font-mono text-[13px]">image</code> to download
            only half.
          </li>
          <li>
            In RunPod, open <strong>Connect → HTTP Service 8188</strong> and
            copy its address (it looks like{" "}
            <code className="font-mono text-[13px] break-all">
              https://abc123-8188.proxy.runpod.net
            </code>
            ).
          </li>
          <li>
            In Artifix choose <strong>Your PC</strong>, paste the address and
            press <strong>Test connection</strong>.
          </li>
          <li>
            <strong>Stop the pod when you are done</strong>: RunPod bills while
            it runs. The volume keeps the models for next time (a small storage
            fee).
          </li>
        </ol>
      </section>

      <section aria-labelledby="colab" className="flex flex-col gap-3">
        <h2 id="colab" className="text-xl font-semibold">
          On Google Colab
        </h2>
        <ol className="list-decimal space-y-1.5 pl-5 text-q-text-secondary">
          <li>
            <a
              href={ENGINE_NOTEBOOK_PATH}
              download
              className="text-primary underline-offset-4 hover:underline"
            >
              Download the Artifix notebook
            </a>
            , then in Colab choose <strong>File → Upload notebook</strong>.
          </li>
          <li>
            Choose <strong>Runtime → Change runtime type</strong> and pick a GPU
            (L4 or A100).
          </li>
          <li>
            Run the cells in order. The last one prints an address ending in{" "}
            <code className="font-mono text-[13px]">.trycloudflare.com</code>.
            Paste it into Artifix under <strong>Your PC</strong> and press{" "}
            <strong>Test connection</strong>.
          </li>
        </ol>
        <p className="text-q-text-secondary">
          Use a paid Colab plan: Google&apos;s rules for free Colab do not allow
          running a generation engine that another site connects to, and free
          sessions are stopped often. Keep the Colab tab open while you work.
        </p>
      </section>

      <section aria-labelledby="safe" className="flex flex-col gap-3">
        <h2 id="safe" className="text-xl font-semibold">
          Safety
        </h2>
        <ul className="list-disc space-y-1.5 pl-5 text-q-text-secondary">
          <li>
            The engine only accepts requests from the {BRAND_NAME} site. Do not
            share its address; anyone with it could use your rented GPU.
          </li>
          <li>
            Our content rules apply on every engine: no one under 18, and no
            real people without their consent.
          </li>
          <li>
            Results are saved to your {BRAND_NAME} library and labeled as AI
            generated, like everything else you make here.{" "}
            <Link
              href="/legal/terms"
              className="text-primary underline-offset-4 hover:underline"
            >
              Terms
            </Link>
          </li>
        </ul>
      </section>
    </div>
  )
}
