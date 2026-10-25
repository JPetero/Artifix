// A faster-whisper-shaped transcript for the clipper tests (decision 13.42):
// sentences spoken at 0.35 s per word with 0.3 s between sentences and one
// long pause (topic change) before the second half.

const SENTENCES = [
  "Welcome back to the channel everyone.",
  "Today we are talking about money and habits.",
  "I want to start with a quick story from last year.",
  "My friend saved almost nothing for ten years.",
  "Then something changed in a single month.",
  "He wrote down every purchase in a small notebook.",
  "It was boring and it took a few minutes each night.",
  "But the numbers surprised him a lot.",
  "Most of the money went to things he did not even like.",
  "So he stopped buying them and moved the money to savings.",
  "Here's the secret nobody tells you about saving money.",
  "You do not need more discipline, you need less friction.",
  "Make the good choice the easy choice every single time.",
  "Automate the transfer on payday so you never see the money.",
  "That one change doubled his savings in six months.",
  "Why do most people fail at this?",
  "Because they try to change everything at once.",
  "Pick one habit and keep it for thirty days.",
  "After that the next habit feels much lighter.",
  "Okay let me show you the notebook he used.",
  "It has three columns for date, item and feeling.",
  "The feeling column is the interesting part.",
  "When the feeling was bad he crossed it out next month.",
  "Simple tools work better than fancy apps for most people.",
  "Stop waiting for the perfect system and start tonight!",
  "Write down three purchases before you go to bed.",
  "Tomorrow you will already know more about your money.",
  "Thanks for watching and see you next week.",
]

export function fixtureWhisperOutput() {
  const words = []
  let t = 0.5
  SENTENCES.forEach((sentence, i) => {
    if (i === 19) t += 2 // topic change
    for (const word of sentence.split(" ")) {
      words.push({ start: Number(t.toFixed(2)), end: Number((t + 0.3).toFixed(2)), word })
      t += 0.35
    }
    t += 0.3
  })
  const duration = Number((t + 1).toFixed(2))
  const energy = Array.from({ length: Math.ceil(duration) }, (_, s) =>
    s >= 40 && s <= 52 ? 0.9 : 0.4
  )
  return JSON.stringify({ language: "en", duration, words, energy })
}
