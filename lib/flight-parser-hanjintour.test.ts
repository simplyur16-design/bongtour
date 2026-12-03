import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  parseFlightSectionHanjintour,
  parseHanjintourFlightsFromSchedule,
  parseHanjintourDateTime,
} from '@/lib/flight-parser-hanjintour'

const FIX = join(__dirname, '__fixtures__', 'hanjintour')

describe('parseHanjintourFlightsFromSchedule', () => {
  it('reads airline, flight no, times and airports from schedule descList (KWWEU0048 fixture)', () => {
    const body = JSON.parse(readFileSync(join(FIX, 'schedule-OP202703210460.json'), 'utf8'))
    const event = JSON.parse(readFileSync(join(FIX, 'event-KWWEU0048-20270321.json'), 'utf8')).eventList[0]
    const flight = parseHanjintourFlightsFromSchedule(body, event)
    expect(flight?.airlineName).toMatch(/대한항공/)
    expect(flight?.outbound?.flightNo).toBe('KE925')
    expect(flight?.outbound?.departureTime).toBe('12:10')
    expect(flight?.outbound?.arrivalTime).toBe('18:30')
    expect(flight?.outbound?.arrivalAirportCode).toBe('AMS')
    expect(flight?.inbound?.flightNo).toBe('KE926')
    expect(flight?.inbound?.departureTime).toBe('21:20')
    expect(flight?.inbound?.arrivalTime).toBe('16:40')
    expect(flight?.inbound?.arrivalAirportCode).toBe('ICN')
    expect(flight?.outbound?.departureDate).toBe('2027-03-21')
  })

  it('parses the same 향발/도착 text pattern via the section parser', () => {
    const text = `▣ [12:10] 대한항공 KE925편 탑승하여 암스테르담 (AMS) 향발 (약 14시간 20분 소요)
▣ [18:30] 암스테르담 (AMS) 도착
▣ [21:20] 대한항공 KE926편 탑승하여 암스테르담 향발 [약 12시간 20분 소요]
▣ [16:40] 인천공항 도착`
    const flight = parseFlightSectionHanjintour(text)
    expect(flight.outbound?.flightNo).toBe('KE925')
    expect(flight.inbound?.flightNo).toBe('KE926')
    expect(flight.inbound?.arrivalAirport).toMatch(/인천/)
  })

  it('returns null/empty when the original has no flight lines', () => {
    expect(parseHanjintourFlightsFromSchedule('보홀을 둘러봅니다. 숙소는 리조트입니다.')).toBeNull()
    expect(parseHanjintourDateTime('27.03.21 (일) 12:10')).toEqual({ date: '2027-03-21', time: '12:10' })
  })
})
