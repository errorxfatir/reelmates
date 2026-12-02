// Fills worker/catalog.json with real poster artwork, backdrops and refreshed
// metadata from TMDB. Reads the API key from the environment or the local,
// gitignored .dev.vars file and never logs it. Re-runnable.
import { readFile, writeFile } from 'node:fs/promises'

const root = new URL('..', import.meta.url)
const catalogPath = new URL('worker/catalog.json', root)
const catalog = JSON.parse(await readFile(catalogPath, 'utf8'))

// TMDB sometimes titles a film differently from its common name.
const TITLE_OVERRIDES = { 807: 'Se7en' }

let key = process.env.TMDB_API_KEY
if (!key) {
  try {
    const vars = await readFile(new URL('.dev.vars', root), 'utf8')
    key = vars.match(/^TMDB_API_KEY\s*=\s*(.+)$/m)?.[1]?.trim()
  } catch {
    /* handled below */
  }
}
if (!key) {
  console.error('No TMDB_API_KEY found in the environment or .dev.vars')
  process.exit(1)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const normalise = (value) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .replace(/^the/, '')

async function get(path) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const url = `https://api.themoviedb.org/3${path}${path.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(key)}&language=en-US`
    const response = await fetch(url, { headers: { Accept: 'application/json' } })
    if (response.status === 429) {
      await sleep(1500 * (attempt + 1))
      continue
    }
    if (!response.ok) throw new Error('HTTP ' + response.status)
    return response.json()
  }
  throw new Error('rate limited')
}

const movies = catalog.movies.filter((movie) => movie.movie_id)
let updated = 0
const mismatched = []
const failed = []

for (const movie of movies) {
  try {
    const data = await get('/movie/' + movie.movie_id)
    const expected = TITLE_OVERRIDES[movie.movie_id] ?? movie.title
    const returned = data.title || data.original_title || ''
    if (!normalise(returned).includes(normalise(expected)) && !normalise(expected).includes(normalise(returned))) {
      mismatched.push(`${movie.title} (${movie.movie_id}) -> ${returned}`)
      continue
    }
    if (data.poster_path) movie.poster = data.poster_path
    if (data.backdrop_path) movie.backdrop = data.backdrop_path
    if (typeof data.runtime === 'number' && data.runtime > 0) movie.runtime = data.runtime
    if (typeof data.vote_average === 'number' && data.vote_average > 0) {
      movie.rating = Math.round(data.vote_average * 10) / 10
    }
    if (Array.isArray(data.genres) && data.genres.length) movie.genres = data.genres.map((genre) => genre.name)
    if (data.release_date) {
      movie.release_date = data.release_date
      movie.year = Number(data.release_date.slice(0, 4)) || movie.year
    }
    if (data.overview) movie.overview = data.overview
    updated++
    console.log('ok   ' + movie.title)
  } catch (error) {
    failed.push(`${movie.title}: ${String(error).slice(0, 60)}`)
  }
}

await writeFile(catalogPath, JSON.stringify(catalog, null, 2) + '\n')

console.log(`\nupdated ${updated}/${movies.length}`)
console.log('with poster:', catalog.movies.filter((movie) => movie.poster).length)
console.log('with backdrop:', catalog.movies.filter((movie) => movie.backdrop).length)
if (mismatched.length) console.log('\nmismatched ids:\n - ' + mismatched.join('\n - '))
if (failed.length) console.log('\nfailed:\n - ' + failed.join('\n - '))
