const categories = { weapons: '武器', spirits: '灵子', equipment: '装备' }
const $ = id => document.getElementById(id)

function element (tag, text, className) {
  const result = document.createElement(tag)
  if (text) result.textContent = text
  if (className) result.className = className
  return result
}

function sourceLink (url, label = '查看来源') {
  const link = element('a', label)
  link.href = url
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  return link
}

function itemCard (item, team = false) {
  const article = element('article')
  article.append(element('p', item.tier, 'tier'), element('h3', item.name, 'item-name'))
  if (team) article.append(element('p', item.members.join(' · '), 'members'))
  article.append(element('p', item.detail, 'detail'), sourceLink(item.url))
  return article
}

async function read (name) {
  const response = await fetch('./data/' + name + '.json')
  if (!response.ok) throw new Error('Unable to load ' + name)
  return response.json()
}

async function start () {
  const [characters, wiki] = await Promise.all([read('characters'), read('wiki')])
  if (!characters.length) throw new Error('Character data is empty')
  const featured = characters.find(character => wiki.builds[character.name]) || characters[0]
  let selected = featured
  let filter = 'all'
  let query = ''
  if (featured.portrait) $('hero-portrait').src = featured.portrait
  const matches = (...values) => values.flat().some(value => value.toLowerCase().includes(query))

  function render () {
    const displayedCharacters = characters.filter(character => matches(character.name, character.aliases))
    $('character-status').textContent = '已收录 ' + characters.length + ' 个角色'
    $('character-list').replaceChildren(...displayedCharacters.map(character => {
      const button = element('button', '', 'character')
      button.type = 'button'
      button.setAttribute('aria-pressed', String(character === selected))
      if (character.portrait) {
        const portrait = element('img')
        portrait.alt = ''
        portrait.referrerPolicy = 'no-referrer'
        portrait.src = character.portrait
        button.append(portrait)
      }
      button.append(element('strong', character.name),
        element('span', character.rarity + ' 星 · ' + character.elements.join(' / ') + ' · ' + character.role))
      button.addEventListener('click', () => {
        selected = character
        render()
        const next = $('character-list').querySelector('[aria-pressed="true"]')
        next?.focus()
      })
      return button
    }))
    if (!displayedCharacters.length) $('character-list').append(element('p', '没有匹配角色，可继续查看下方配装和配队搜索结果。', 'empty'))

    const build = wiki.builds[selected.name]
    const searchBuild = query && matches(selected.name, selected.aliases)
    $('equipment-character').textContent = selected.name
    $('team-character').textContent = selected.name
    $('rotation-character').textContent = selected.name
    $('build-summary').textContent = build?.summary || '这个角色的详细配装还在整理。'
    $('build-note').textContent = build?.note || '攻略随游戏版本变化，请以客户端显示为准。'
    const sources = [...(build?.sources || []), ...wiki.sources]
    $('source-list').replaceChildren(...sources.map(source => {
      const row = element('li')
      row.append(sourceLink(source.url, source.label))
      return row
    }))
    $('filters').hidden = !build
    $('equipment-list').replaceChildren()
    $('team-list').replaceChildren()
    $('rotation-list').replaceChildren()

    if (build) {
      for (const [key, title] of Object.entries(categories)) {
        if (filter !== 'all' && filter !== key) continue
        const items = build[key].filter(item => searchBuild || matches(title, item.name, item.tier, item.detail))
        if (!items.length) continue
        const group = element('section', '', 'item-group')
        const cards = element('div', '', 'items')
        cards.append(...items.map(item => itemCard(item)))
        group.append(element('h3', title), cards)
        $('equipment-list').append(group)
      }
      const teams = build.teams.filter(team => searchBuild || matches(team.name, team.tier, team.members, team.detail))
      $('team-list').append(...teams.map(team => itemCard(team, true)))
      for (const step of (build.steps || selected.guideCard?.steps || []).filter(step => searchBuild || matches(step.tag, step.heading, step.body))) {
        const article = element('article')
        article.append(element('p', step.tag, 'tier'), element('h3', step.heading, 'item-name'), element('p', step.body, 'detail'))
        $('rotation-list').append(article)
      }
    }

    if (!$('equipment-list').childElementCount) $('equipment-list').append(element('p', '暂无匹配配装。', 'empty'))
    if (!$('team-list').childElementCount) $('team-list').append(element('p', '暂无匹配配队。', 'empty'))
    if (!$('rotation-list').childElementCount) $('rotation-list').append(element('p', '暂无匹配步骤。', 'empty'))
  }

  $('filters').addEventListener('click', event => {
    const button = event.target.closest('button[data-filter]')
    if (!button) return
    filter = button.dataset.filter
    for (const option of $('filters').querySelectorAll('button')) option.setAttribute('aria-pressed', String(option === button))
    render()
  })
  $('search').addEventListener('input', event => {
    query = event.target.value.trim().toLowerCase()
    const exact = characters.find(character => [character.name, ...character.aliases].includes(query))
    if (exact) selected = exact
    render()
  })
  render()
}

start().catch(error => {
  console.error(error)
  $('load-error').hidden = false
})
