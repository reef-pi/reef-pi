import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as v from './validation_helper'

describe('Validation Helper', () => {
  it('NameFor', () => {
    const name = v.NameFor('prefix', 'name')
    expect(name).toBe('prefix.name')
  })

  it('ShowError should be falsy if there is no error', () => {
    const errors = { field2: 'some error' }
    const touched = { field1: true, field2: false }
    const result = v.ShowError('field1', touched, errors)
    expect(result).toBeFalsy()
  })

  it('ShowError should be falsy if not touched', () => {
    const errors = { field1: 'some error' }
    const touched = { field1: false, field2: false }
    const result = v.ShowError('field1', touched, errors)
    expect(result).toBeFalsy()
  })

  it('ShowError should be truthy if error exists and touched', () => {
    const errors = { field1: 'some error' }
    const touched = { field1: true }
    const result = v.ShowError('field1', touched, errors)
    expect(result).toBeTruthy()
  })

  it('Should get the error that exists', () => {
    const errors = { field1: 'some error' }
    const result = v.ErrorMessage(errors, 'field1')
    expect(result).toBe('some error')
  })

  it('Should get null if there is no error', () => {
    const errors = { field2: 'some error' }
    const result = v.ErrorMessage(errors, 'field1')
    expect(result).toBeNull()
  })

  it('Should get the first error for an array', () => {
    const errors = { field1: [null, null, 'some error', 'error 2'] }
    const result = v.ErrorMessage(errors, 'field1')
    expect(result).toBe('some error')
  })

  it('Should resolve a path to object reference', () => {
    const obj = { a: { b: { c: 'got it' } } }
    const actual = v.PathToObject('a.b.c', obj)
    expect(actual).toBe('got it')
  })

  it('<ErrorFor /> with error', () => {
    const errors = { field1: [null, null, 'some error', 'error 2'] }
    const touched = { field1: true }

    const html = renderToStaticMarkup(<v.ErrorFor name='field1' touched={touched} errors={errors} />)
    expect(html).toContain('some error')
    // Same look as the Form primitive's field error, announced as an alert (#3543).
    expect(html).toContain('reefpi-field-error')
    expect(html).toContain('role="alert"')
  })

  it('<ErrorFor /> without error', () => {
    const errors = { field2: [null, null, 'some error', 'error 2'] }
    const touched = { field1: true }

    const html = renderToStaticMarkup(<v.ErrorFor name='field1' touched={touched} errors={errors} />)
    expect(html).toBe('')
  })

  it('is never called as a plain function (it is a React component)', () => {
    const fs = require('fs')
    const path = require('path')
    const offenders = []
    const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).forEach(entry => {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) return walk(full)
      if (!/\.jsx?$/.test(entry.name) || /\.test\.jsx?$/.test(entry.name)) return
      if (/\bErrorFor\(/.test(fs.readFileSync(full, 'utf8'))) offenders.push(full)
    })
    walk(path.resolve(__dirname, '..'))
    expect(offenders).toEqual([])
  })
})
