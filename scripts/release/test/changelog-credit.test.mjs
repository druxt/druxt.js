import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import http from 'node:http'

const require = createRequire(import.meta.url)
const changelog = require('../../../.changeset/changelog.cjs')
const https = require('https')
const { getReleaseLine, github } = changelog

const COMMIT = '96b3a089c5d2a3f1b8e7d6c5b4a3928170615243'
const OTHER = '237a5ce9a1b2c3d4e5f60718293a4b5c6d7e8f90'
const pullFor = github.pullFor
const get = https.get
const token = process.env.GITHUB_TOKEN

afterEach(() => {
  github.pullFor = pullFor
  https.get = get
  if (token === undefined) delete process.env.GITHUB_TOKEN
  else process.env.GITHUB_TOKEN = token
})

const stub = (author) => {
  const asked = []
  github.pullFor = async (commit) => {
    asked.push(commit)
    return author
  }
  return asked
}

for (const association of [
  'CONTRIBUTOR',
  'FIRST_TIME_CONTRIBUTOR',
  'FIRST_TIMER',
  'NONE',
]) {
  test(`an outside contributor (${association}) is thanked at the end of the entry`, async () => {
    stub({ login: 'BalderSKY', association, type: 'User' })
    const line = await getReleaseLine({
      summary: 'fix(#1157): drop input typed while another entity loads.',
      commit: COMMIT,
    })
    assert.match(
      line,
      /\/commit\/96b3a089[^)]*\)\) Thanks \[@BalderSKY\]\(https:\/\/github\.com\/BalderSKY\)\.$/,
    )
  })
}

for (const association of ['OWNER', 'MEMBER', 'COLLABORATOR']) {
  test(`a maintainer (${association}) is not thanked`, async () => {
    stub({ login: 'Decipher', association, type: 'User' })
    const line = await getReleaseLine({
      summary: 'fix(#1165): link a link field to its resolvable_uri.',
      commit: COMMIT,
    })
    assert.doesNotMatch(line, /Thanks/)
  })
}

test('a bot is not thanked', async () => {
  stub({ login: 'renovate[bot]', association: 'NONE', type: 'Bot' })
  const line = await getReleaseLine({
    summary: 'fix: update axios.',
    commit: COMMIT,
  })
  assert.doesNotMatch(line, /Thanks/)
})

test('the pull request is looked up by the commit that names the change', async () => {
  const asked = stub(null)
  await getReleaseLine({
    summary: `fix: keep the slot.\n\nCommit: ${OTHER}`,
    commit: COMMIT,
  })
  assert.deepEqual(asked, [OTHER])
})

test('a Thanks line credits the people it names, and is left out of the body', async () => {
  const asked = stub({
    login: 'someone-else',
    association: 'CONTRIBUTOR',
    type: 'User',
  })
  const line = await getReleaseLine({
    summary:
      'fix: keep the slot.\n\nThe store too.\nThanks: @BalderSKY, @second-person',
    commit: COMMIT,
  })
  assert.match(
    line,
    / Thanks \[@BalderSKY\]\(https:\/\/github\.com\/BalderSKY\) and \[@second-person\]\(https:\/\/github\.com\/second-person\)\.\n/,
  )
  assert.match(line, /\n {2}The store too\.$/)
  assert.doesNotMatch(line, /Thanks:|someone-else/)
  assert.deepEqual(asked, [])
})

test('a Thanks line in a code block stays an example', async () => {
  stub(null)
  const line = await getReleaseLine({
    summary: 'docs: show the footer.\n\n```\nThanks: @someone\n```',
    commit: COMMIT,
  })
  assert.ok(line.includes('Thanks: @someone'), line)
  assert.doesNotMatch(line, /Thanks \[@/)
})

test('an entry is written as before when the lookup fails', async () => {
  stub(null)
  const before = await getReleaseLine({
    summary: 'fix: keep the slot.',
    commit: COMMIT,
  })
  github.pullFor = async () => {
    throw new Error('GitHub is down')
  }
  assert.equal(
    await getReleaseLine({ summary: 'fix: keep the slot.', commit: COMMIT }),
    before,
  )
})

test('without a token, nothing is looked up', async () => {
  delete process.env.GITHUB_TOKEN
  assert.equal(await pullFor(COMMIT), null)
})

test('every Thanks line is credited', async () => {
  stub(null)
  const line = await getReleaseLine({
    summary: 'fix: keep the slot.\n\nThanks: @first\nThanks: @second, @third',
    commit: COMMIT,
  })
  assert.match(
    line,
    / Thanks \[@first\]\([^)]*\), \[@second\]\([^)]*\) and \[@third\]\([^)]*\)\.$/,
  )
})

// Answers the changelog's GitHub requests from a local server. close() drops
// any open connection first, as Node 16 has no server.closeAllConnections().
const serve = async (handler) => {
  const sockets = new Set()
  const server = http.createServer(handler)
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  https.get = (options, callback) =>
    http.get({ ...options, host: '127.0.0.1', port }, callback)
  process.env.GITHUB_TOKEN = 'test-token'
  return {
    close: () => {
      for (const socket of sockets) socket.destroy()
      return new Promise((resolve) => server.close(resolve))
    },
  }
}

// The lookup's answer, or 'pending' if it hasn't come within two seconds.
const settles = (lookup) => {
  let timer
  return Promise.race([
    lookup.then((author) => ({ author })),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve('pending'), 2000)
    }),
  ]).finally(() => clearTimeout(timer))
}

test('a response that breaks off settles the lookup', async () => {
  // A server that sends the headers and the start of a body, then drops the
  // connection, the way a stalled GitHub response ends after the timeout.
  const server = await serve((request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.write('[')
    setTimeout(() => response.socket.destroy(), 20)
  })

  try {
    assert.deepEqual(await settles(pullFor(COMMIT)), { author: null })
  } finally {
    await server.close()
  }
})

test('a response that never ends is given up after the deadline', async () => {
  // Data arrives often enough that the socket's idle timeout never fires.
  let trickle
  const server = await serve((request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.write('[')
    trickle = setInterval(() => response.write(' '), 50)
  })
  const deadline = github.deadline
  github.deadline = 300

  try {
    assert.deepEqual(await settles(pullFor(COMMIT)), { author: null })
  } finally {
    github.deadline = deadline
    clearInterval(trickle)
    await server.close()
  }
})
