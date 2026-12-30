import React from 'react'
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { Formik, Form, Field } from 'formik'
import * as Yup from 'yup'
import FocusFirstError, { errorPaths, focusFirstInvalid } from './focus_first_error'

afterEach(cleanup)

const schema = Yup.object().shape({
  name: Yup.string().required('Name is required'),
  config: Yup.object().shape({
    jack: Yup.string().required('Select a jack')
  })
})

function TestForm ({ initial = { other: '', name: '', config: { jack: '' } }, marked = false }) {
  return (
    <Formik initialValues={initial} validationSchema={schema} onSubmit={() => {}}>
      {({ errors, touched }) => (
        <Form>
          <FocusFirstError />
          <Field name='other' data-testid='other' />
          <div className={marked && touched.name && errors.name ? 'is-invalid' : ''}>
            <Field name='name' data-testid='name' />
          </div>
          <Field as='select' name='config.jack' data-testid='jack'>
            <option value=''>--</option>
            <option value='1'>J1</option>
          </Field>
          <button type='submit' data-testid='save'>Save</button>
        </Form>
      )}
    </Formik>
  )
}

describe('errorPaths', () => {
  it('flattens nested objects and arrays to dotted paths', () => {
    expect(errorPaths({ name: 'x', config: { jack: 'y' }, steps: [undefined, { type: 'z' }] }))
      .toEqual(['name', 'config.jack', 'steps.1.type'])
    expect(errorPaths({})).toEqual([])
    expect(errorPaths(undefined)).toEqual([])
  })
})

describe('focusFirstInvalid', () => {
  it('picks the first invalid control in document order, skipping disabled ones', () => {
    document.body.innerHTML = `
      <form>
        <input name='ok' />
        <input name='a' disabled aria-invalid='true' />
        <div class='is-invalid'><input name='b' /></div>
        <select name='c' aria-invalid='true'></select>
      </form>`
    const form = document.querySelector('form')
    const target = focusFirstInvalid(form, { b: 'required', c: 'required' })
    expect(target.getAttribute('name')).toBe('b')
    expect(document.activeElement).toBe(target)
  })

  it('does nothing without errors', () => {
    document.body.innerHTML = "<form><input name='a' aria-invalid='true' /></form>"
    expect(focusFirstInvalid(document.querySelector('form'), {})).toBeNull()
  })
})

describe('FocusFirstError', () => {
  it('focuses the first invalid field by name after a failed submit', async () => {
    const { getByTestId } = render(<TestForm />)
    getByTestId('save').focus()
    fireEvent.click(getByTestId('save'))
    await waitFor(() => expect(document.activeElement).toBe(getByTestId('name')))
  })

  it('focuses the control inside an .is-invalid wrapper', async () => {
    const { getByTestId } = render(<TestForm marked />)
    fireEvent.click(getByTestId('save'))
    await waitFor(() => expect(document.activeElement).toBe(getByTestId('name')))
  })

  it('falls through to a nested path when earlier fields are valid', async () => {
    const { getByTestId } = render(<TestForm initial={{ other: '', name: 'Heater', config: { jack: '' } }} />)
    fireEvent.click(getByTestId('save'))
    await waitFor(() => expect(document.activeElement).toBe(getByTestId('jack')))
  })

  it('leaves focus alone when the form is valid', async () => {
    const { getByTestId } = render(<TestForm initial={{ other: '', name: 'Heater', config: { jack: '1' } }} />)
    getByTestId('save').focus()
    fireEvent.click(getByTestId('save'))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(document.activeElement).toBe(getByTestId('save'))
  })

  it('does not move focus again until the next submit', async () => {
    const { getByTestId } = render(<TestForm />)
    fireEvent.click(getByTestId('save'))
    await waitFor(() => expect(document.activeElement).toBe(getByTestId('name')))
    getByTestId('other').focus()
    fireEvent.change(getByTestId('other'), { target: { value: 'typing' } })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(document.activeElement).toBe(getByTestId('other'))
  })

  it('renders without a Formik context', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => render(<form><FocusFirstError /></form>)).not.toThrow()
    warn.mockRestore()
  })
})
