// H78: a story's data loads only when the story opens. The data file and its images are found by name: until the builder
// (tools/method-stories) has written them, nothing is found, and the story says it is not available.
import type { PoreStory, SiftStory, StoryImages } from './types'

const DATA = import.meta.glob('./sift/data/story.json', { import: 'default' })
const IMAGES = import.meta.glob('./sift/data/*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>
const PORE_DATA = import.meta.glob('./pores/data/story.json', { import: 'default' })
const PORE_IMAGES = import.meta.glob('./pores/data/*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>

async function decoded(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

/** Every image file the data names: the prints, the detection's blurs, the dive's crops and the bends. */
export function imageFiles(data: SiftStory): Record<string, string> {
  const files: Record<string, string> = {}
  for (const role of ['reference', 'probe', 'other'] as const) files[role] = data.images[role].file
  data.detection.forEach((level, index) => {
    files[`blur${index}`] = level.file
  })
  for (const role of ['reference', 'probe'] as const) {
    files[`octave-${role}`] = data.dive[role].crop.file
    files[`native-${role}`] = data.dive[role].native.file
  }
  if (data.plain.same.warp) files['warp-same'] = data.plain.same.warp
  if (data.plain.other.warp) files['warp-other'] = data.plain.other.warp
  return files
}

/** The SIFT stories' data and decoded images, or null when the data file is not there. */
export async function loadSift(): Promise<{ data: SiftStory; images: StoryImages } | null> {
  const load = DATA['./sift/data/story.json']
  if (load === undefined) return null
  const data = (await load()) as SiftStory
  if (data.schema !== 2 || data.story !== 'sift') return null
  const files = Object.entries(imageFiles(data))
  const urls = files.map(([, file]) => IMAGES[`./sift/data/${file}`])
  if (urls.some((url) => url === undefined)) return null
  const decodedImages = await Promise.all(urls.map((url) => decoded(url!)))
  const images: StoryImages = {}
  files.forEach(([name], index) => {
    images[name] = decodedImages[index]!
  })
  return { data, images }
}

/** The pore stories' data and decoded images (stage 2: Pore SIFT and Pore CNN), or null when the data file is not there. */
export async function loadPores(): Promise<{ data: PoreStory; images: StoryImages } | null> {
  const load = PORE_DATA['./pores/data/story.json']
  if (load === undefined) return null
  const data = (await load()) as PoreStory
  if (data.schema !== 1 || data.story !== 'pores') return null
  const files = Object.entries(data.files)
  const urls = files.map(([, file]) => PORE_IMAGES[`./pores/data/${file}`])
  if (urls.some((url) => url === undefined)) return null
  const decodedImages = await Promise.all(urls.map((url) => decoded(url!)))
  const images: StoryImages = {}
  files.forEach(([name], index) => {
    images[name] = decodedImages[index]!
  })
  return { data, images }
}
