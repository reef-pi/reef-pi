import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import CollapsibleList from './collapsible_list'
import Collapsible from './collapsible'

describe('Collapsible', () => {
  const noop = () => {}
  const Content = (props) => {
    return (
      <div>
        This is inner content
        <button type='button' id='submit' onClick={() => props.onSubmit('ok')}>click</button>
      </div>
    )
  }

  const makeCollapsible = (props = {}) => {
    const instance = new Collapsible({
      name: 'test',
      title: 'title',
      expanded: false,
      readOnly: true,
      item: { id: 1, name: 'item' },
      onToggle: jest.fn(),
      onDelete: jest.fn(),
      onEdit: jest.fn(),
      onSubmit: jest.fn(),
      children: <Content onSubmit={jest.fn()} />,
      ...props
    })
    instance.setState = update => {
      const next = typeof update === 'function' ? update(instance.state, instance.props) : update
      instance.state = { ...instance.state, ...next }
    }
    return instance
  }

  const makeCollapsibleList = (children) => {
    const instance = new CollapsibleList({ children })
    instance.setState = update => {
      const next = typeof update === 'function' ? update(instance.state, instance.props) : update
      instance.state = { ...instance.state, ...next }
    }
    return instance
  }

  const visitElements = (node, predicate, matches = []) => {
    if (node == null || typeof node === 'boolean') {
      return matches
    }
    if (Array.isArray(node)) {
      node.forEach(child => visitElements(child, predicate, matches))
      return matches
    }
    if (React.isValidElement(node)) {
      if (predicate(node)) {
        matches.push(node)
      }
      visitElements(node.props && node.props.children, predicate, matches)
      visitElements(node.props && node.props.footer, predicate, matches)
    }
    return matches
  }

  it('does not show content when collapsed', () => {
    const instance = makeCollapsible({ expanded: false })
    const markup = renderToStaticMarkup(instance.render())
    expect(markup).not.toContain('This is inner content')
    expect(markup).not.toContain('id="submit"')
  })

  it('shows content when expanded', () => {
    const instance = makeCollapsible({ expanded: true, readOnly: false })
    const markup = renderToStaticMarkup(instance.render())
    expect(markup).toContain('This is inner content')
    expect(markup).toContain('id="submit"')
  })

  it('shows Edit button when readOnly', () => {
    const instance = makeCollapsible({ expanded: true, readOnly: true })
    const markup = renderToStaticMarkup(instance.render())
    expect(markup).toContain('id="edit-test"')
  })

  it('does not show Edit button when readOnly is false', () => {
    const instance = makeCollapsible({ expanded: true, readOnly: false })
    const markup = renderToStaticMarkup(instance.render())
    expect(markup).not.toContain('id="edit-test"')
  })

  it('fires edit function', () => {
    const onEdit = jest.fn()
    const instance = makeCollapsible({ onEdit })
    const event = { stopPropagation: jest.fn() }
    instance.handleEdit(event)
    expect(event.stopPropagation).toHaveBeenCalled()
    expect(onEdit).toHaveBeenCalledWith('test')
  })

  it('returns focus to the edit trigger when an inline edit is cancelled', () => {
    const focus = jest.fn()
    const instance = makeCollapsible({ expanded: true, readOnly: false })
    const originalGetElementById = document.getElementById
    document.getElementById = jest.fn(() => ({ focus }))

    const form = visitElements(instance.render(), element => element.type === Content)[0]
    form.props.onCancel()
    instance.props = { ...instance.props, readOnly: true }
    instance.componentDidUpdate({ ...instance.props, readOnly: false })

    expect(document.getElementById).toHaveBeenCalledWith('edit-test')
    expect(focus).toHaveBeenCalled()
    document.getElementById = originalGetElementById
  })

  it('fires delete function', () => {
    const item = { id: 7 }
    const onDelete = jest.fn()
    const instance = makeCollapsible({ item, onDelete })
    const event = { stopPropagation: jest.fn() }
    instance.handleDelete(event)
    expect(event.stopPropagation).toHaveBeenCalled()
    expect(onDelete).toHaveBeenCalledWith(item)
  })

  it('fires onToggle function', () => {
    const onToggle = jest.fn()
    const instance = makeCollapsible({ expanded: true, onToggle })
    const titleNode = visitElements(
      instance.render(),
      element => typeof element.props.className === 'string' && element.props.className.includes('collapsible-title')
    )[0]

    titleNode.props.onClick()
    expect(onToggle).toHaveBeenCalledWith('test')
  })

  it('opens from a real button that reports its state and the region it controls (#3613)', () => {
    const closed = renderToStaticMarkup(makeCollapsible({ expanded: false }).render())
    expect(closed).toMatch(/<button type="button" class="collapsible-title" aria-expanded="false"/)
    expect(closed).not.toContain('aria-controls')

    const open = renderToStaticMarkup(makeCollapsible({ expanded: true }).render())
    expect(open).toContain('aria-expanded="true" aria-controls="collapsible-body-test"')
    expect(open).toContain('id="collapsible-body-test"')
  })

  it('fires submit function and forwards values to the child submit handler', () => {
    const onSubmit = jest.fn()
    const childSubmit = jest.fn()
    const instance = makeCollapsible({
      expanded: true,
      onSubmit,
      children: <Content onSubmit={childSubmit} />
    })

    const child = visitElements(instance.render(), element => element.type === Content)[0]
    child.props.onSubmit('done')

    expect(onSubmit).toHaveBeenCalledWith('test')
    expect(childSubmit).toHaveBeenCalledWith('done')
  })

  it('expands and clears readOnly when edit is clicked in CollapsibleList', () => {
    const child = <Collapsible name='test' title='title'><Content onSubmit={noop} /></Collapsible>
    const list = makeCollapsibleList(child)

    expect(list.state.expanded.test).toBe(false)
    expect(list.state.readOnly.test).toBe(true)

    list.onEdit('test')
    expect(list.state.expanded.test).toBe(true)
    expect(list.state.readOnly.test).toBe(false)
  })

  it('adds a new panel as collapsed', () => {
    const initialChild = <Collapsible name='test' title='title'><Content onSubmit={noop} /></Collapsible>
    const state = makeCollapsibleList(initialChild).state
    const nextChildren = [<Collapsible key='another' name='another' title='another'><div /></Collapsible>]

    const derived = CollapsibleList.getDerivedStateFromProps({ children: nextChildren }, state)
    expect(derived.expanded.another).toBe(false)
    expect(derived.readOnly.another).toBe(true)
  })

  it('renders a ToggleSwitch when onToggleState is provided', () => {
    const markup = renderToStaticMarkup(
      makeCollapsible({ onToggleState: jest.fn(), enabled: true, readOnly: true }).render()
    )
    expect(markup).toContain('role="switch"')
    expect(markup).toContain('aria-checked="true"')
  })

  describe('with a read-only view followed by a form', () => {
    const View = () => <div id='view'>chart area</div>

    it('renders both children when expanded and only the form gets readOnly/onSubmit', () => {
      const formSubmit = jest.fn()
      const onSubmit = jest.fn()
      const children = [
        <View key='view' />,
        <Content key='form' onSubmit={formSubmit} />
      ]
      const instance = makeCollapsible({ expanded: true, readOnly: false, onSubmit, children })
      const rendered = instance.render()
      const markup = renderToStaticMarkup(rendered)
      expect(markup).toContain('chart area')
      expect(markup).toContain('This is inner content')

      const view = visitElements(rendered, element => element.type === View)[0]
      expect(view.props.readOnly).toBeUndefined()
      const form = visitElements(rendered, element => element.type === Content)[0]
      expect(form.props.readOnly).toBe(false)
      form.props.onSubmit({ a: 1 })
      expect(onSubmit).toHaveBeenCalledWith('test')
      expect(formSubmit).toHaveBeenCalledWith({ a: 1 })
    })

    it('renders neither child when collapsed', () => {
      const children = [<View key='view' />, <Content key='form' onSubmit={jest.fn()} />]
      const markup = renderToStaticMarkup(makeCollapsible({ expanded: false, children }).render())
      expect(markup).not.toContain('chart area')
      expect(markup).not.toContain('This is inner content')
    })

    it('renders only the summary in separate read mode', () => {
      const children = [<View key='view' />, <Content key='form' onSubmit={jest.fn()} />]
      const markup = renderToStaticMarkup(makeCollapsible({
        expanded: true,
        readOnly: true,
        separateEdit: true,
        overflowActions: true,
        actionsLabel: 'Controller actions',
        children
      }).render())

      expect(markup).toContain('chart area')
      expect(markup).not.toContain('This is inner content')
      expect(markup).toContain('aria-label="Controller actions"')
      expect(markup).not.toContain('id="edit-test"')
    })

    it('lists extra menu actions between Edit and Delete', () => {
      const onReset = jest.fn()
      const rendered = makeCollapsible({
        separateEdit: true,
        overflowActions: true,
        menuItems: [{ label: 'Reset usage', onSelect: onReset }],
        children: [<View key='view' />, <Content key='form' onSubmit={jest.fn()} />]
      }).render()
      // The menu is in the row's trailing slot, not its children.
      const menu = visitElements(rendered.props.trailing, element => Array.isArray(element.props?.items))[0]
      expect(menu.props.items).toHaveLength(3)
      expect(menu.props.items[1].label).toBe('Reset usage')
      menu.props.items[1].onSelect()
      expect(onReset).toHaveBeenCalled()
    })

    it('renders only the form in separate edit mode and forwards cancel', () => {
      const onCancel = jest.fn()
      const children = [<View key='view' />, <Content key='form' onSubmit={jest.fn()} />]
      const instance = makeCollapsible({
        expanded: true,
        readOnly: false,
        separateEdit: true,
        overflowActions: true,
        onCancel,
        children
      })
      const rendered = instance.render()
      const markup = renderToStaticMarkup(rendered)
      const form = visitElements(rendered, element => element.type === Content)[0]

      expect(markup).not.toContain('chart area')
      expect(markup).toContain('This is inner content')
      expect(markup).not.toContain('role="switch"')
      form.props.onCancel()
      expect(onCancel).toHaveBeenCalledWith('test')
    })

    it('returns an edited panel to its expanded summary when cancelled', () => {
      const child = <Collapsible name='test' title='title'><Content onSubmit={noop} /></Collapsible>
      const list = makeCollapsibleList(child)
      list.onEdit('test')

      list.onCancel('test')

      expect(list.state.expanded.test).toBe(true)
      expect(list.state.readOnly.test).toBe(true)
    })
  })
})
