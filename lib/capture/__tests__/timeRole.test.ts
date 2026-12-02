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

  it('classifies collection and ordering as actions, not arrival events', () => {
    expect(classifyCaptureTimeRole('Pick up sample flashing from Bunnings Albany at 2pm')).toBe('act');
    expect(classifyCaptureTimeRole('Order 20 roofing screws for Glade Place')).toBe('act');
    expect(classifyCaptureTimeRole('Drop off the samples at the supplier')).toBe('act');
  });

  it('classifies explicit deadlines before generic action words', () => {
    expect(classifyCaptureTimeRole('Submit the report by Friday')).toBe('deadline');
  });

  it('classifies explicit events and leaves ambiguous text unknown', () => {
    expect(classifyCaptureTimeRole('Attend the client meeting at 2pm')).toBe('event');
    expect(classifyCaptureTimeRole('Friday at 7pm')).toBe('unknown');
    expect(classifyCaptureTimeRole('')).toBe('unknown');
  });

  it('classifies next-encounter reminders as conditional, not scheduled work', () => {
    expect(classifyCaptureTimeRole('Remind me to ask James about the invoice when I next see him, not today necessarily')).toBe('conditional');
  });

  it('classifies ask and remind as actions when no encounter condition exists', () => {
    expect(classifyCaptureTimeRole('Ask James about the invoice')).toBe('act');
    expect(classifyCaptureTimeRole('Remind me to call Ben')).toBe('act');
  });
});

describe('isBookingForEvent', () => {
  it('does not schedule the booking at the event time', () => {
    expect(isBookingForEvent('Book a table for 7pm Friday at Sky City')).toBe(true);
    expect(isBookingForEvent('Call the restaurant on Friday')).toBe(false);
    expect(isBookingForEvent('Schedule the client for tomorrow')).toBe(false);
  });
});
