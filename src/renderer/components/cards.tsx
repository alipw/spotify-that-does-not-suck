import type { Cover as CoverType } from '@shared/types'
import { href, type Route } from '../lib/router'
import { Cover } from './ui'

interface Card {
  route: Route
  title: string
  detail?: string
  cover: CoverType | null
  round?: boolean
}

export function Cards({ cards }: { cards: Card[] }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-x-5 gap-y-6">
      {cards.map((card) => (
        <li key={href(card.route)}>
          <a href={href(card.route)} className="group block">
            <Cover
              cover={card.cover}
              size="large"
              className={`aspect-square w-full group-hover:brightness-90 ${card.round ? 'rounded-full' : 'rounded-md'}`}
            />
            <p className="mt-2.5 truncate font-medium">{card.title}</p>
            {card.detail && <p className="truncate text-muted">{card.detail}</p>}
          </a>
        </li>
      ))}
    </ul>
  )
}
