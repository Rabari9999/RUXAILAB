import { enableAutoUnmount, mount } from '@vue/test-utils'
import { useStore } from 'vuex'
import SartAnalytics from '@/ux/UserTest/components/UnmoderatedTestAnalytics/SartAnalytics.vue'
import {
  ALL_SART_TASKS,
  getSARTResponses,
  getSARTTaskDefinitions,
} from '@/ux/UserTest/utils/sartData'

jest.mock('vuex', () => ({ useStore: jest.fn() }))
jest.mock('chart.js', () => ({
  Chart: Object.assign(function MockChart() {}, { register() {} }),
  RadialLinearScale: {},
  PointElement: {},
  LineElement: {},
  Filler: {},
  Tooltip: {},
  Legend: {},
  RadarController: {},
}))

// Every dimension gets the same rating, so SA = 3 * value - 3 * value + 4 * value
const sartAnswers = (value) => ({
  instability: value,
  complexity: value,
  variability: value,
  arousal: value,
  concentration: value,
  division: value,
  spareCapacity: value,
  informationQuantity: value,
  informationQuality: value,
  familiarity: value,
})

const userTasks = [
  { id: 'before', taskName: 'Before the task', taskType: 'sart' },
  { id: 'checkout', taskName: 'Checkout', taskType: 'text-area' },
  { id: 'after', taskName: 'After the task', taskType: 'sart' },
]

const answers = {
  user1: {
    fullName: 'User 1',
    tasks: [
      { taskId: 'before', sartAnswers: sartAnswers(2) },
      { taskId: 'checkout' },
      { taskId: 'after', sartAnswers: sartAnswers(6) },
    ],
  },
  user2: {
    fullName: 'User 2',
    tasks: {
      before: { taskId: 'before', sartAnswers: sartAnswers(3) },
      checkout: { taskId: 'checkout' },
      after: { taskId: 'after', sartAnswers: sartAnswers(5) },
    },
  },
}

describe('SART task analytics', () => {
  it('lists only tasks that contain a SART form', () => {
    expect(getSARTTaskDefinitions(userTasks)).toEqual([
      { task: userTasks[0], index: 0, id: 'before' },
      { task: userTasks[2], index: 2, id: 'after' },
    ])
  })

  it('keeps the results of each SART task apart and joins them for All tasks', () => {
    const definitions = getSARTTaskDefinitions(userTasks)

    const before = getSARTResponses(answers, definitions, 0)
    expect(before.map((response) => response.saScore)).toEqual([8, 12])
    expect(before.map((response) => response.taskName)).toEqual([
      'Before the task',
      'Before the task',
    ])

    const after = getSARTResponses(answers, definitions, 2)
    expect(after.map((response) => response.saScore)).toEqual([24, 20])
    expect(after.map((response) => response.name)).toEqual(['User 1', 'User 2'])

    expect(getSARTResponses(answers, definitions, ALL_SART_TASKS)).toHaveLength(
      4,
    )
  })

  it('matches older answers saved without a taskId by task position', () => {
    const definitions = getSARTTaskDefinitions(userTasks)
    const legacy = {
      user: { tasks: { 0: { sartAnswers: sartAnswers(1) } } },
    }

    const [response] = getSARTResponses(legacy, definitions, 0)
    expect(response.saScore).toBe(4)
    expect(response.name).toBe('Participant 1')
  })
})

describe('SartAnalytics task filter', () => {
  enableAutoUnmount(afterEach)

  // jsdom has no canvas; the radar chart is skipped when there is no context
  beforeEach(() => {
    jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(() => null)
  })

  afterEach(() => jest.restoreAllMocks())

  const mountSartAnalytics = (tasks = userTasks, responses = answers) => {
    useStore.mockReturnValue({
      getters: {
        test: { testStructure: { userTasks: tasks } },
        visibleUserAnswers: responses,
      },
    })
    return mount(SartAnalytics, {
      global: {
        mocks: { $t: (key) => key },
        stubs: {
          VSelect: {
            props: ['modelValue', 'items'],
            emits: ['update:modelValue'],
            // Preserve numeric option values, as Vuetify does.
            template: `<select :value="modelValue"
              @change="$emit('update:modelValue', items[$event.target.selectedIndex].value)">
              <option v-for="item in items" :key="item.value" :value="item.value">
                {{ item.title }}
              </option>
            </select>`,
          },
          VDataTable: {
            props: ['items'],
            template: `<table><tbody><tr v-for="(item, index) in items" :key="index">
              <td><slot name="item.user" :item="item" /></td>
              <td><slot name="item.saScore" :item="item" /></td>
              <td><slot name="item.actions" :item="item" /></td>
            </tr></tbody></table>`,
          },
        },
      },
    })
  }

  const displayedRows = (wrapper) =>
    wrapper.findAll('tbody tr').map((row) =>
      row
        .findAll('td')
        .slice(0, 2)
        .map((cell) => cell.text()),
    )

  it('offers All tasks and each SART task by name', () => {
    const wrapper = mountSartAnalytics()

    expect(wrapper.findAll('option').map((option) => option.text())).toEqual([
      'All tasks',
      'Before the task',
      'After the task',
    ])
    expect(wrapper.get('select').element.value).toBe(ALL_SART_TASKS)
  })

  it('shows only the selected task, then restores All tasks in the summary and table', async () => {
    const wrapper = mountSartAnalytics()
    const allRows = [
      ['User 1', '8.0'],
      ['User 1', '24.0'],
      ['User 2', '12.0'],
      ['User 2', '20.0'],
    ]
    expect(wrapper.get('.text-h2').text()).toBe('16.0')
    expect(displayedRows(wrapper)).toEqual(allRows)

    await wrapper.get('select').setValue('2')

    expect(wrapper.get('.text-h2').text()).toBe('22.0')
    expect(displayedRows(wrapper)).toEqual([
      ['User 1', '24.0'],
      ['User 2', '20.0'],
    ])

    await wrapper.get('select').setValue(ALL_SART_TASKS)

    expect(wrapper.get('.text-h2').text()).toBe('16.0')
    expect(displayedRows(wrapper)).toEqual(allRows)
  })

  it('shows an empty summary and table for a task with no responses', async () => {
    const wrapper = mountSartAnalytics([
      ...userTasks,
      { id: 'unanswered', taskName: 'Unanswered task', taskType: 'sart' },
    ])

    await wrapper.get('select').setValue('3')

    expect(wrapper.get('.text-h2').text()).toBe('0.0')
    expect(displayedRows(wrapper)).toEqual([])
  })

  it('filters numeric task IDs saved by the application', async () => {
    const wrapper = mountSartAnalytics(
      userTasks.map(({ taskName, taskType }) => ({ taskName, taskType })),
      {
        user: {
          fullName: 'User 1',
          tasks: [
            { taskId: 0, sartAnswers: sartAnswers(2) },
            { taskId: 1 },
            { taskId: 2, sartAnswers: sartAnswers(6) },
          ],
        },
      },
    )
    expect(wrapper.get('.text-h2').text()).toBe('16.0')
    expect(displayedRows(wrapper)).toHaveLength(2)

    await wrapper.get('select').setValue('2')

    expect(wrapper.get('.text-h2').text()).toBe('24.0')
    expect(displayedRows(wrapper)).toEqual([['User 1', '24.0']])
  })

  it('closes an open response dialog when the task changes', async () => {
    const wrapper = mountSartAnalytics()
    await wrapper.get('tbody v-btn').trigger('click')
    expect(wrapper.vm.detailsModal).toBe(true)

    await wrapper.get('select').setValue('0')

    expect(wrapper.vm.detailsModal).toBe(false)
    expect(wrapper.vm.selectedResponse).toBe(null)
  })
})
