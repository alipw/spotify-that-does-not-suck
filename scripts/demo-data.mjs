/** An invented library, in the shapes Spotify's Web API uses. */
const ARTISTS = ['Paper Harbor', 'Nila Voss', 'Low Tide Radio', 'Marigold Engine', 'The Second Ferry', 'Okto', 'Glasshouse Kids']
const FIRST = ['Slow', 'Electric', 'Northern', 'Borrowed', 'Quiet', 'Neon', 'Salt', 'Paper', 'Second', 'Golden', 'Hollow']
const LAST = ['Weather', 'Rooms', 'Signals', 'Mornings', 'Machines', 'Letters', 'Harbor', 'Static', 'Gardens', 'Miles']
const COLOURS = [['#c2410c', '#fde68a'], ['#0f766e', '#a7f3d0'], ['#6d28d9', '#fbcfe8'], ['#1d4ed8', '#fca5a5'], ['#222222', '#dddddd'], ['#be123c', '#fed7aa'], ['#3f6212', '#fef08a']]

export function library(base) {
  const images = (i) => [640, 300, 64].map((width) => ({ url: `${base}/cover/${i}.svg`, width, height: width }))
  const artists = ARTISTS.map((name, i) => ({ id: `artist${i}`, uri: `spotify:artist:artist${i}`, name, images: images(i) }))
  const albums = Array.from({ length: 21 }, (_, i) => ({
    id: `album${i}`,
    uri: `spotify:album:album${i}`,
    name: `${FIRST[(i * 3) % FIRST.length]} ${LAST[(i * 7) % LAST.length]}`,
    release_date: `${2005 + i}-05-01`,
    artists: [artists[i % artists.length]],
    images: images(i),
  }))
  const tracks = Array.from({ length: 420 }, (_, i) => {
    const album = albums[i % albums.length]
    return {
      type: 'track',
      id: `track${i}`,
      uri: `spotify:track:track${i}`,
      name: `${FIRST[(i * 5) % FIRST.length]} ${LAST[(i * 3 + Math.floor(i / 11)) % LAST.length]}`,
      duration_ms: 140_000 + ((i * 7919) % 150_000),
      explicit: i % 9 === 0,
      is_playable: i % 41 !== 40,
      artists: i % 6 === 0 ? [album.artists[0], artists[(i + 2) % artists.length]] : album.artists,
      album,
    }
  })
  const playlists = ['Late drive', 'Kitchen, loud', 'Focus without words', 'Songs dad sent', 'Rain', 'Discover something', '2016'].map(
    (name, i) => ({
      id: `playlist${i}`,
      uri: `spotify:playlist:playlist${i}`,
      name,
      images: images(i + 2),
      // One that a personal app may not read.
      owner: { id: i === 5 ? 'spotify' : 'you', display_name: i === 5 ? 'Spotify' : 'You' },
      items: i === 5 ? undefined : { total: 30 + i * 45 },
    }),
  )
  return { artists, albums, tracks, playlists }
}

export function coverSvg(i) {
  const [back, front] = COLOURS[i % COLOURS.length]
  const shapes = [
    `<circle cx="150" cy="150" r="88" fill="${front}"/>`,
    `<path d="M0 220 L300 70 V300 H0Z" fill="${front}"/>`,
    `<path d="M60 60h70v180H60zM170 60h70v180h-70z" fill="${front}"/>`,
  ]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect width="300" height="300" fill="${back}"/>${shapes[i % shapes.length]}</svg>`
}
