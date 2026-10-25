import { describe, expect, it } from 'vitest';
import { classifyCaptureTimeRole, isBookingForEvent } from '../timeRole';

describe('classifyCaptureTimeRole', () => {
  it('classifies booking as an action rather than a timed event', () => {
    expect(classifyCaptureTimeRole('Book a table for Friday at 7pm at Sky City')).toBe('act');
    expect(classifyCaptureTimeRole('Reserve a hotel room for 8pm')).toBe('act');
  });

  it('classifies arrival language separately', () => {
    expect(classifyCaptureTimeRole('Arrive at the airport at 6am')).toBe('arrival');
    expect(classifyCaptureTimeRole('Flight landing at 13:00')).toBe('arrival');
  });

  it('classifies explicit deadlines before generic action words', () => {
    expect(classifyCaptureTimeRole('Submit the report by Friday')).toBe('deadline');
  });

  it('classifies explicit events and leaves ambiguous text unknown', () => {
    expect(classifyCaptureTimeRole('Attend the client meeting at 2pm')).toBe('event');
    expect(classifyCaptureTimeRole('Friday at 7pm')).toBe('unknown');
    expect(classifyCaptureTimeRole('')).toBe('unknown');
  });
});

describe('isBookingForEvent', () => {
  it('does not schedule the booking at the event time', () => {
    expect(isBookingForEvent('Book a table for 7pm Friday at Sky City')).toBe(true);
    expect(isBookingForEvent('Call the restaurant on Friday')).toBe(false);
    expect(isBookingForEvent('Schedule the client for tomorrow')).toBe(false);
  });
});
