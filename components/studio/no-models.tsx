/** Shown instead of the studio when no generation models are enabled. */
export function NoModels() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6 text-center">
      <div className="flex max-w-xl flex-col items-center gap-3">
        <h1 className="text-q-headline-md-semi-bold">
          No models are available right now.
        </h1>
        <p className="text-sm text-muted-foreground">
          Generation opens as soon as an admin enables a model. Please check
          back soon.
        </p>
      </div>
    </main>
  )
}
