import type { EnvironmentPreset } from '../contracts/environment-preset.ts';
import {
  DAY_NIGHT_DESCRIPTOR,
  NIGHT_LIGHT_DESCRIPTOR,
} from '../contracts/native-day-night.ts';
import { WEATHER_DESCRIPTOR } from '../contracts/native-weather.ts';
import { selectedDayNight } from '../resource-validation/native-day-night.ts';
import { selectedWeather } from '../resource-validation/native-weather.ts';
import { ProjectError } from '../contracts/project.ts';

export const ENVIRONMENT_FIELDS = {
  dayNight: DAY_NIGHT_DESCRIPTOR.fields,
  weather: WEATHER_DESCRIPTOR.fields,
  nightLight: NIGHT_LIGHT_DESCRIPTOR.fields,
};
export function defaultEnvironment(): EnvironmentPreset {
  return {
    version: 'environment-preset/1',
    presetId: 'environment:default',
    name: '晴朗昼夜',
    dayNight: Object.fromEntries(
      DAY_NIGHT_DESCRIPTOR.fields.map((f) => [f.name, f.default]),
    ),
    weather: Object.fromEntries(
      WEATHER_DESCRIPTOR.fields.map((f) => [
        f.name,
        f.name === 'mode' ? 'clear' : f.default,
      ]),
    ),
    nightLight: Object.fromEntries(
      NIGHT_LIGHT_DESCRIPTOR.fields.map((f) => [f.name, f.default]),
    ),
  };
}
export function parseEnvironmentPreset(value: unknown): EnvironmentPreset {
  const p = value as EnvironmentPreset;
  const fail = (): never => {
    throw new ProjectError(
      'ENVIRONMENT_PRESET_INVALID',
      '环境预设需要有效版本、稳定身份和有界昼夜/天气参数。',
    );
  };
  if (
    !p ||
    typeof p !== 'object' ||
    Array.isArray(p) ||
    JSON.stringify(p).length > 16384 ||
    Object.keys(p).sort().join('|') !==
      'dayNight|name|nightLight|presetId|version|weather' ||
    p.version !== 'environment-preset/1' ||
    typeof p.presetId !== 'string' ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]{0,159}$/.test(p.presetId) ||
    typeof p.name !== 'string' ||
    !p.name.trim() ||
    p.name.length > 256 ||
    !p.dayNight ||
    (p.weather !== null && !p.weather) ||
    (p.nightLight !== null && !p.nightLight)
  )
    fail();
  const component = (type: string, data: Record<string, string | number>) => ({
    id: 'environment:validation-' + type.split(':')[1],
    type,
    enabled: true,
    data,
  });
  const sun = {
    components: [
      component('render:directional-light', {}),
      component('render:day-night', p.dayNight),
      ...(p.weather ? [component('render:weather', p.weather)] : []),
    ],
  };
  selectedDayNight(sun);
  selectedWeather(sun);
  if (p.nightLight)
    selectedDayNight({
      components: [
        component('render:point-light', {}),
        component('render:night-light', p.nightLight),
      ],
    });
  return structuredClone(p);
}
