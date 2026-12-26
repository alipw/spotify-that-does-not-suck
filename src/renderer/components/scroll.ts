import { createContext } from 'react'

/** The element that scrolls the current page. Long lists render only what it shows. */
export const ScrollContext = createContext<HTMLElement>(document.body)
