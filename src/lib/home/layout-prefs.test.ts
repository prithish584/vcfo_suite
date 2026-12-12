/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it } from 'vitest';
import { hideCard, moveCard, readHomeLayout, showCard, writeHomeLayout } from './layout-prefs';
import { homeWidgetsFor } from './widgets';

describe('personal Home layout (ONE-APP.md, P7)', () => {
  beforeEach(() => window.localStorage.clear());

  it('keeps each person\'s layout apart, and reset clears it', () => {
    expect(readHomeLayout('u-1')).toBeNull();
    writeHomeLayout('u-1', ['clients', 'my_day']);
    expect(readHomeLayout('u-1')).toEqual(['clients', 'my_day']);
    expect(readHomeLayout('u-2')).toBeNull();
    writeHomeLayout('u-1', null);
    expect(readHomeLayout('u-1')).toBeNull();
  });

  it('ignores a broken saved value', () => {
    window.localStorage.setItem('vcfo.home.layout.u-1', '{nope');
    expect(readHomeLayout('u-1')).toBeNull();
  });

  it('moves, hides and adds cards', () => {
    expect(moveCard(['my_day', 'clients', 'top_risks'], 'clients', -1)).toEqual(['clients', 'my_day', 'top_risks']);
    expect(moveCard(['my_day', 'clients'], 'my_day', -1)).toEqual(['my_day', 'clients']);
    expect(hideCard(['my_day', 'clients'], 'my_day')).toEqual(['clients']);
    expect(showCard(['clients'], 'my_day')).toEqual(['clients', 'my_day']);
    expect(showCard(['clients'], 'clients')).toEqual(['clients']);
  });

  it('a personal layout still cannot show a card the person does not hold', () => {
    const lead = { role: 'intern', access: ['clients.view'] };
    expect(homeWidgetsFor(lead, ['team_load', 'clients']).map((w) => w.id)).toEqual(['clients']);
  });
});
