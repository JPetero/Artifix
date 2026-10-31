"use client"

import { useMemo, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Clapperboard, ImagePlus, Plus, Shirt, Trash2 } from "lucide-react"

import { PRIMARY } from "@/components/admin/admin-ui"
import type { CardAction } from "@/components/studio/generation-card"
import { AssetField, SingleAssetField } from "@/components/studios/asset-field"
import {
  ChoiceChips,
  ChoiceSelect,
  Step,
  Stepper,
  TextBlock,
  TextLine,
} from "@/components/studios/controls"
import {
  EngineGenerate,
  EngineRunsOn,
  LocalResults,
} from "@/components/engines/engine-generate"
import { EnginePanel } from "@/components/engines/engine-panel"
import { CutoutPanel } from "@/components/engines/cutout-panel"
import { useEngine, type Engine } from "@/components/engines/use-engine"
import { StudioFrame } from "@/components/studios/studio-frame"
import { useStudioRunner } from "@/components/studios/use-studio-runner"
import { Button } from "@/components/ui/button"
import { deleteCastMember, updateCastMember } from "@/lib/cast/actions"
import {
  basePlane,
  MAX_SHOT_OUTFIT_IMAGES,
  PORTRAIT_OPTIONS,
  sheetPlanes,
  CAST_IMAGE_MODEL,
  CAST_KIND_LABELS,
  CAST_MODELS,
  CAST_VIDEO_MODEL,
  CHARACTER_TRAITS,
  DESCRIPTION_MAX,
  LOOK_OUTFIT_MAX,
  lookPlane,
  MAX_IMAGES,
  MAX_LOOK_IMAGES,
  MAX_LOOKS,
  MAX_SHOT_PRODUCTS,
  movePlane,
  NAME_MAX,
  shotPlane,
  type CastImage,
  type CastKind,
  type CastLook,
  type CastMember,
} from "@/lib/cast/model"
import { getStyle, STYLE_PACKS } from "@/lib/cast/styles"
import { enumOptions } from "@/lib/studios/fields"
import { finish, type StudioAsset } from "@/lib/studios/plane"
import { runToLibraryItems } from "@/lib/studio/gallery-items"
import type { RunRecord } from "@/lib/studio/history"

const NONE = "none"
const ASPECTS = enumOptions(CAST_IMAGE_MODEL, "aspectRatio")
const SIZES = enumOptions(CAST_IMAGE_MODEL, "imageSize")

const BASE_ASPECT: Record<CastKind, string> = {
  character: "3:4",
  outfit: "3:4",
  location: "16:9",
  product: "1:1",
}

const DESCRIPTION_HINT: Record<CastKind, string> = {
  character:
    "Anything the traits miss: face shape, freckles, a scar, how they carry themselves.",
  outfit: "Every garment, its color, fabric and fit, and the shoes.",
  location: "What the place looks like: era, materials, light, weather.",
  product: "Shape, color, material, label text, size.",
}

function toAssets(images: readonly CastImage[], owner: string): StudioAsset[] {
  return images.map((image) => ({
    id: `${owner}:${image.url}`,
    url: image.url,
    kind: "image",
    ...(image.label ? { name: image.label } : {}),
  }))
}

function fromAssets(assets: readonly StudioAsset[]): CastImage[] {
  return assets.map((asset) => ({ url: asset.url, label: asset.name ?? "" }))
}

function addImage(images: readonly CastImage[], url: string, max: number) {
  if (images.some((image) => image.url === url)) return [...images]
  return [...images, { url, label: "" }].slice(-max)
}

function resultAsset(url: string): StudioAsset {
  return { id: url, url, kind: "image" }
}

/**
 * One Cast member (decision 13.78): its details and reference images, a
 * character's looks, and for a character the shoot and "Make it move"
 * steps. Generations are ordinary runs over catalog models (they land in
 * the library); a finished image is added to the member or a look from its
 * result card, and Save stores the member.
 */
export function CastEditor({
  member: saved,
  cast,
}: {
  member: CastMember
  /** The user's whole Cast, for the outfit, location and product pickers. */
  cast: readonly CastMember[]
}) {
  const router = useRouter()
  const runner = useStudioRunner(CAST_MODELS)
  const engine = useEngine(runner)
  const [member, setMember] = useState<CastMember>(saved)
  const [dirty, setDirty] = useState(false)
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(
    null
  )
  const [pending, start] = useTransition()
  const isCharacter = member.kind === "character"
  const kindLabel = CAST_KIND_LABELS[member.kind].one

  const edit = (change: (current: CastMember) => CastMember) => {
    setMember(change)
    setDirty(true)
    setStatus(null)
  }
  const editLook = (id: string, change: (look: CastLook) => CastLook) =>
    edit((current) => ({
      ...current,
      looks: current.looks.map((look) =>
        look.id === id ? change(look) : look
      ),
    }))

  const others = useMemo(
    () => cast.filter((item) => item.id !== member.id),
    [cast, member.id]
  )
  const outfits = others.filter((item) => item.kind === "outfit")
  const locations = others.filter((item) => item.kind === "location")
  const products = others.filter((item) => item.kind === "product")

  // Base image ------------------------------------------------------------
  const [base, setBase] = useState({
    aspectRatio: BASE_ASPECT[member.kind],
    imageSize: "1K",
  })
  // From scratch, a character gets several portraits to choose from (13.142).
  const options = isCharacter && !member.images.length ? PORTRAIT_OPTIONS : 1
  const baseBuild = useMemo(
    () =>
      finish(
        Array.from({ length: options }, (_, i) => ({
          label: isCharacter
            ? options > 1
              ? `Portrait option ${i + 1}`
              : "Portrait"
            : "Reference",
          plane: basePlane(member, base),
        }))
      ),
    [base, isCharacter, member, options]
  )
  const sheetBuild = useMemo(
    () =>
      member.images.length
        ? finish(sheetPlanes(member, { aspectRatio: "3:4", imageSize: "1K" }))
        : { runs: [], error: "Keep a portrait first: the sheet copies its face." },
    [member]
  )

  // Shoot -----------------------------------------------------------------
  const [shot, setShot] = useState({
    lookId: NONE,
    locationId: NONE,
    productIds: [] as string[],
    scene: "",
    outfit: [] as StudioAsset[],
    aspectRatio: "9:16",
    imageSize: "1K",
    styleId: "",
  })
  const shotBuild = useMemo(() => {
    if (!isCharacter) return finish([])
    if (!member.images.length && !member.looks.some((l) => l.images.length))
      return {
        runs: [],
        error: "Add or generate a portrait first, so the face carries over.",
      }
    if (!shot.scene.trim())
      return { runs: [], error: "Describe the scene to shoot." }
    const look = member.looks.find((l) => l.id === shot.lookId) ?? null
    const location = locations.find((l) => l.id === shot.locationId) ?? null
    return finish([
      {
        label: "Shot",
        plane: shotPlane(
          {
            character: member,
            look,
            location,
            products: products.filter((p) => shot.productIds.includes(p.id)),
            scene: shot.scene,
            outfitImages: shot.outfit,
            style: getStyle(shot.styleId),
          },
          { aspectRatio: shot.aspectRatio, imageSize: shot.imageSize }
        ),
      },
    ])
  }, [isCharacter, locations, member, products, shot])

  // Make it move ----------------------------------------------------------
  const [move, setMove] = useState({
    image: null as StudioAsset | null,
    direction: "",
    duration: 5,
  })
  const moveBuild = useMemo(
    () =>
      move.image
        ? finish([
            {
              label: "Clip",
              plane: movePlane(move.image, move.direction, {
                duration: move.duration,
              }),
            },
          ])
        : { runs: [], error: "Pick the image to animate." },
    [move]
  )

  const images = useMemo(
    () =>
      runner.results
        .filter((record) => record.surface === "image")
        .flatMap(runToLibraryItems),
    [runner.results]
  )

  const actionsFor = (kind: "image" | "video", url: string): CardAction[] => {
    if (kind !== "image") return []
    const list: CardAction[] = [
      {
        id: "add-member",
        label: `Add to ${member.name}`,
        icon: ImagePlus,
        onSelect: () =>
          edit((current) => ({
            ...current,
            images: addImage(current.images, url, MAX_IMAGES),
          })),
      },
      ...member.looks.map((look) => ({
        id: `add-look-${look.id}`,
        label: `Add to look “${look.name}”`,
        icon: Shirt,
        onSelect: () =>
          editLook(look.id, (current) => ({
            ...current,
            images: addImage(current.images, url, MAX_LOOK_IMAGES),
          })),
      })),
    ]
    if (isCharacter)
      list.push({
        id: "move",
        label: "Make it move",
        icon: Clapperboard,
        onSelect: () =>
          setMove((current) => ({
            ...current,
            image: resultAsset(url),
          })),
      })
    return list
  }
  const actions = (record: RunRecord, url: string) =>
    record.surface === "image" || record.surface === "video"
      ? actionsFor(record.surface, url)
      : []

  const save = () =>
    start(async () => {
      const result = await updateCastMember({ ...member })
      if (!result.ok) {
        setStatus({ error: true, text: result.error })
        return
      }
      setMember(result.data)
      setDirty(false)
      setStatus({ error: false, text: "Saved." })
      router.refresh()
    })

  const remove = () => {
    if (
      !window.confirm(
        `Delete ${member.name} from your Cast? Its images stay in your library.`
      )
    )
      return
    start(async () => {
      const result = await deleteCastMember({ id: member.id })
      if (!result.ok) {
        setStatus({ error: true, text: result.error })
        return
      }
      router.push("/cast")
      router.refresh()
    })
  }

  const saveBar = (
    <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-white/8 bg-background/90 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
      <button
        type="button"
        className={PRIMARY}
        onClick={save}
        disabled={pending || !dirty}
      >
        {pending ? "Saving…" : dirty ? "Save changes" : "Saved"}
      </button>
      {status ? (
        <span
          role={status.error ? "alert" : "status"}
          className={
            status.error
              ? "text-xs text-[#ff8a8a]"
              : "text-xs text-muted-foreground"
          }
        >
          {status.text}
        </span>
      ) : dirty ? (
        <span className="text-xs text-muted-foreground">Unsaved changes</span>
      ) : null}
    </div>
  )

  let index = 0
  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-6 px-4 pt-4 pb-12 md:px-8 md:pt-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Link
            href="/cast"
            className="text-xs text-muted-foreground hover:underline"
          >
            ← Cast
          </Link>
          <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[36px] md:leading-10">
            {member.name}
          </h1>
          <p className="text-sm text-muted-foreground">{kindLabel}</p>
        </div>
        <Button variant="outline" size="sm" onClick={remove} disabled={pending}>
          <Trash2 aria-hidden />
          Delete
        </Button>
      </header>

      <EnginePanel engine={engine} />
      <StudioFrame runner={runner} actions={actions}>
        <Step
          index={++index}
          title="Details"
          description={
            isCharacter
              ? "Pick traits and describe them. Every field is optional except the name."
              : "Describe it so every shot gets it right."
          }
        >
          <TextLine
            label="Name"
            value={member.name}
            maxLength={NAME_MAX}
            onChange={(name) => edit((current) => ({ ...current, name }))}
          />
          {isCharacter
            ? CHARACTER_TRAITS.map((trait) => (
                <ChoiceChips
                  key={trait.key}
                  label={trait.label}
                  auto
                  options={trait.options.map((value) => ({
                    value,
                    label: value,
                  }))}
                  value={member.traits[trait.key] ?? ""}
                  onChange={(value) =>
                    edit((current) => {
                      const traits = { ...current.traits }
                      if (value) traits[trait.key] = value
                      else delete traits[trait.key]
                      return { ...current, traits }
                    })
                  }
                />
              ))
            : null}
          <TextBlock
            label="Description"
            optional
            value={member.description}
            maxLength={DESCRIPTION_MAX}
            rows={3}
            placeholder={DESCRIPTION_HINT[member.kind]}
            onChange={(description) =>
              edit((current) => ({ ...current, description }))
            }
          />
          {saveBar}
        </Step>

        <Step
          index={++index}
          title={isCharacter ? "Face and reference images" : "Reference images"}
          description={
            isCharacter
              ? "The first images are the character's identity. Generate a portrait from the traits, or add photos of an AI face (or a real person who agreed)."
              : "Pictures every shot copies. Generate one from the description, or add your own."
          }
        >
          <AssetField
            label="Images"
            kind="image"
            max={MAX_IMAGES}
            value={toAssets(member.images, member.id)}
            onChange={(next) =>
              edit((current) => ({ ...current, images: fromAssets(next) }))
            }
            extra={images}
          />
          <CutoutPanel
            engine={engine}
            images={member.images}
            from={`cutout-${member.id}`}
            onCutout={(url) =>
              edit((current) => ({
                ...current,
                images: addImage(current.images, url, MAX_IMAGES),
              }))
            }
          />
          <ChoiceChips
            label="Aspect ratio"
            options={ASPECTS}
            value={base.aspectRatio}
            onChange={(aspectRatio) =>
              setBase((current) => ({ ...current, aspectRatio }))
            }
          />
          <ChoiceChips
            label="Size"
            options={SIZES}
            value={base.imageSize}
            onChange={(imageSize) =>
              setBase((current) => ({ ...current, imageSize }))
            }
          />
          <EngineRunsOn
            engine={engine}
            model={CAST_IMAGE_MODEL}
            surface="image"
            detail={
              member.images.length
                ? "your images go in as references"
                : "from the details above"
            }
          />
          <EngineGenerate
            runner={runner}
            engine={engine}
            build={baseBuild}
            surface="image"
            aspect={base.aspectRatio}
            label={
              isCharacter
                ? options > 1
                  ? "Generate portrait options"
                  : "Generate portrait"
                : "Generate reference"
            }
            note={
              options > 1
                ? "Pick the face you like: “Add to” on it, then save."
                : "Then use “Add to” on the result and save."
            }
          />
        </Step>

        {isCharacter ? (
          <Step
            index={++index}
            title="Character sheet"
            description="The kept face from the front, three-quarter and profile, smiling, serious and full body. Add the ones that look right, so every shot and clip keeps the same person."
          >
            <EngineRunsOn
              engine={engine}
              model={CAST_IMAGE_MODEL}
              surface="image"
              detail="your images go in as references"
            />
            <EngineGenerate
              runner={runner}
              engine={engine}
              build={sheetBuild}
              surface="image"
              aspect="3:4"
              label="Make the character sheet"
              note="Then use “Add to” on the views you like and save."
            />
          </Step>
        ) : null}

        {isCharacter ? (
          <Step
            index={++index}
            title="Looks"
            description="A look is the character in one outfit, full body. Shots in that look use its images first."
          >
            {member.looks.map((look) => (
              <LookEditor
                key={look.id}
                runner={runner}
                engine={engine}
                member={member}
                look={look}
                outfits={outfits}
                extra={images}
                onChange={(change) => editLook(look.id, change)}
                onRemove={() =>
                  edit((current) => ({
                    ...current,
                    looks: current.looks.filter((l) => l.id !== look.id),
                  }))
                }
              />
            ))}
            <div>
              <Button
                variant="outline"
                size="sm"
                disabled={member.looks.length >= MAX_LOOKS}
                onClick={() =>
                  edit((current) => ({
                    ...current,
                    looks: [
                      ...current.looks,
                      {
                        id: crypto.randomUUID(),
                        name: `Look ${current.looks.length + 1}`,
                        outfit: "",
                        outfitId: null,
                        images: [],
                      },
                    ],
                  }))
                }
              >
                <Plus aria-hidden />
                Add look
              </Button>
            </div>
            {saveBar}
          </Step>
        ) : null}

        {isCharacter ? (
          <Step
            index={++index}
            title="Shoot a scene"
            description="The character, their look, a place and products go in together as references."
          >
            <TextBlock
              label="Scene"
              value={shot.scene}
              maxLength={1500}
              rows={3}
              placeholder="Sitting at a window table in a busy café, laughing, morning light"
              onChange={(scene) =>
                setShot((current) => ({ ...current, scene }))
              }
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <ChoiceSelect
                label="Look"
                options={[
                  { value: NONE, label: "Base images" },
                  ...member.looks.map((look) => ({
                    value: look.id,
                    label: look.name,
                  })),
                ]}
                value={shot.lookId}
                onChange={(lookId) =>
                  setShot((current) => ({ ...current, lookId }))
                }
              />
              <ChoiceSelect
                label="Location"
                options={[
                  { value: NONE, label: "None" },
                  ...locations.map((item) => ({
                    value: item.id,
                    label: item.name,
                  })),
                ]}
                value={shot.locationId}
                onChange={(locationId) =>
                  setShot((current) => ({ ...current, locationId }))
                }
              />
            </div>
            <AssetField
              label="Outfit pictures"
              kind="image"
              max={MAX_SHOT_OUTFIT_IMAGES}
              value={shot.outfit}
              onChange={(outfit) =>
                setShot((current) => ({ ...current, outfit }))
              }
              extra={images}
            />
            <p className="-mt-2 text-xs text-muted-foreground">
              Upload clothes to put on {member.name}: a dress, a hat, a jacket.
              Works on Your PC too; a clip made from the shot keeps the outfit.
            </p>
            {products.length ? (
              <ProductPicker
                products={products}
                value={shot.productIds}
                onChange={(productIds) =>
                  setShot((current) => ({ ...current, productIds }))
                }
              />
            ) : null}
            {!locations.length || !products.length ? (
              <p className="text-xs text-muted-foreground">
                Add locations and products on the{" "}
                <Link href="/cast" className="underline">
                  Cast page
                </Link>{" "}
                to use them here.
              </p>
            ) : null}
            <ChoiceChips
              label="Aspect ratio"
              options={ASPECTS}
              value={shot.aspectRatio}
              onChange={(aspectRatio) =>
                setShot((current) => ({ ...current, aspectRatio }))
              }
            />
            <ChoiceChips
              label="Style"
              auto
              options={STYLE_PACKS.map((style) => ({
                value: style.id,
                label: style.name,
              }))}
              value={shot.styleId}
              onChange={(styleId) =>
                setShot((current) => ({ ...current, styleId }))
              }
            />
            <EngineRunsOn
              engine={engine}
              model={CAST_IMAGE_MODEL}
              surface="image"
              detail="up to 10 references"
            />
            <EngineGenerate
              runner={runner}
              engine={engine}
              build={shotBuild}
              surface="image"
              aspect={shot.aspectRatio}
              label="Shoot"
            />
          </Step>
        ) : null}

        {isCharacter ? (
          <Step
            index={++index}
            title="Make it move"
            description="Turn a shot into a short clip. Use “Make it move” on a result, or pick any image."
          >
            <SingleAssetField
              label="Image"
              required
              kind="image"
              value={move.image}
              onChange={(image) =>
                setMove((current) => ({ ...current, image }))
              }
              extra={images}
            />
            <TextBlock
              label="Motion"
              optional
              value={move.direction}
              maxLength={1000}
              rows={2}
              placeholder="She turns to the camera and smiles; slow push-in"
              onChange={(direction) =>
                setMove((current) => ({ ...current, direction }))
              }
            />
            <Stepper
              label="Length"
              value={move.duration}
              min={3}
              max={15}
              unit="s"
              onChange={(duration) =>
                setMove((current) => ({ ...current, duration }))
              }
            />
            <EngineRunsOn
              engine={engine}
              model={CAST_VIDEO_MODEL}
              surface="video"
            />
            <EngineGenerate
              runner={runner}
              engine={engine}
              build={moveBuild}
              surface="video"
              aspect={shot.aspectRatio}
              label="Make it move"
            />
          </Step>
        ) : null}
      </StudioFrame>
      <LocalResults engine={engine} actions={actionsFor} />
    </div>
  )
}

function LookEditor({
  runner,
  engine,
  member,
  look,
  outfits,
  extra,
  onChange,
  onRemove,
}: {
  runner: ReturnType<typeof useStudioRunner>
  engine: Engine
  member: CastMember
  look: CastLook
  outfits: readonly CastMember[]
  extra: Parameters<typeof AssetField>[0]["extra"]
  onChange: (change: (look: CastLook) => CastLook) => void
  onRemove: () => void
}) {
  const [imageSize, setImageSize] = useState("1K")
  const outfit = outfits.find((item) => item.id === look.outfitId) ?? null
  const build = useMemo(() => {
    if (!member.images.length)
      return {
        runs: [],
        error: "Add or generate the character's portrait first.",
      }
    if (!look.outfit.trim() && !outfit)
      return { runs: [], error: "Describe the outfit or pick one." }
    return finish([
      {
        label: look.name,
        plane: lookPlane(member, look, outfit, {
          aspectRatio: "3:4",
          imageSize,
        }),
      },
    ])
  }, [imageSize, look, member, outfit])

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-white/8 bg-white/[0.02] p-3">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <TextLine
            label="Look name"
            value={look.name}
            maxLength={NAME_MAX}
            onChange={(name) => onChange((current) => ({ ...current, name }))}
          />
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onRemove}
          aria-label={`Remove look ${look.name}`}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
      <TextBlock
        label="Outfit"
        optional={Boolean(outfit)}
        value={look.outfit}
        maxLength={LOOK_OUTFIT_MAX}
        rows={2}
        placeholder="Oversized cream knit sweater, light blue jeans, white sneakers"
        onChange={(text) =>
          onChange((current) => ({ ...current, outfit: text }))
        }
      />
      {outfits.length ? (
        <ChoiceSelect
          label="Outfit from your Cast"
          options={[
            { value: NONE, label: "None" },
            ...outfits.map((item) => ({ value: item.id, label: item.name })),
          ]}
          value={look.outfitId ?? NONE}
          onChange={(value) =>
            onChange((current) => ({
              ...current,
              outfitId: value === NONE ? null : value,
            }))
          }
        />
      ) : null}
      <AssetField
        label="Look images"
        kind="image"
        max={MAX_LOOK_IMAGES}
        value={toAssets(look.images, look.id)}
        onChange={(next) =>
          onChange((current) => ({ ...current, images: fromAssets(next) }))
        }
        extra={extra}
      />
      <ChoiceChips
        label="Size"
        options={SIZES}
        value={imageSize}
        onChange={setImageSize}
      />
      <EngineGenerate
        runner={runner}
        engine={engine}
        build={build}
        surface="image"
        aspect="3:4"
        label="Generate look"
      />
    </div>
  )
}

function ProductPicker({
  products,
  value,
  onChange,
}: {
  products: readonly CastMember[]
  value: readonly string[]
  onChange: (next: string[]) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">
        Products{" "}
        <span className="text-xs font-normal text-muted-foreground">
          Up to {MAX_SHOT_PRODUCTS}
        </span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {products.map((product) => {
          const on = value.includes(product.id)
          return (
            <button
              key={product.id}
              type="button"
              aria-pressed={on}
              disabled={!on && value.length >= MAX_SHOT_PRODUCTS}
              onClick={() =>
                onChange(
                  on
                    ? value.filter((id) => id !== product.id)
                    : [...value, product.id]
                )
              }
              className={`inline-flex h-8 items-center rounded-full border px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 ${
                on
                  ? "border-white bg-white text-[rgb(11,11,11)]"
                  : "border-white/12 bg-white/[0.03] hover:bg-white/10"
              }`}
            >
              {product.name}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}
