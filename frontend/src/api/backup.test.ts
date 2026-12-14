import { describe, expect, it } from 'vitest'
import { filenameFrom, serverMessage } from './backup'

describe('database backup download', () => {
  it('takes the file name the server sent', () => {
    expect(filenameFrom('attachment; filename=budget_tracker.sql', 'fallback.sql')).toBe('budget_tracker.sql')
    expect(filenameFrom('attachment; filename="budget_tracker.sql"', 'fallback.sql')).toBe('budget_tracker.sql')
    expect(filenameFrom("attachment; filename*=UTF-8''budget%20tracker.sql", 'fallback.sql')).toBe('budget tracker.sql')
    expect(filenameFrom('', 'budget_tracker.sql')).toBe('budget_tracker.sql')
  })

  it('reads the reason out of a JSON error that arrived as a file', async () => {
    const err = {
      message: 'Request failed with status code 500',
      response: { data: new Blob([JSON.stringify({ message: 'The database export failed.' })], { type: 'application/json' }) },
    }

    await expect(serverMessage(err)).resolves.toMatchObject({ message: 'The database export failed.' })
  })

  it('leaves other errors as they are', async () => {
    const err = { message: 'Network Error' }

    await expect(serverMessage(err)).resolves.toBe(err)
  })
})
