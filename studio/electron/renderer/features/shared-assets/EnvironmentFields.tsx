import type { EnvironmentPreset } from '../../../../contracts/environment-preset.ts';
import {
  ENVIRONMENT_FIELDS,
  defaultEnvironment,
} from '../../../../environment/preset.ts';

const labels: Record<string, string> = {
  periodTicks: '周期（Tick）',
  anchorTick: '时间锚点（Tick）',
  startHour: '起始小时',
  azimuthDegrees: '太阳方位角',
  maxElevationDegrees: '太阳最高仰角',
  sunIntensity: '太阳强度',
  nightAmbient: '夜间环境亮度',
  environmentIntensity: '环境反射强度',
  mode: '天气模式',
  startPhase: '天气起始相位',
  intensity: '天气强度',
  windX: '东西风速',
  windZ: '南北风速',
  seed: '天气种子',
  dropCount: '雨滴容量',
  dayFactor: '白天灯光比例',
};
export function EnvironmentFields({
  value,
  onChange,
  disabled = false,
}: {
  value: EnvironmentPreset;
  onChange: (v: EnvironmentPreset) => void;
  disabled?: boolean;
}) {
  return (
    <div className="environment-fields">
      {(['dayNight', 'weather', 'nightLight'] as const).map((section) => (
        <fieldset key={section} disabled={disabled}>
          <legend>
            {section === 'dayNight'
              ? '昼夜'
              : section === 'weather'
                ? '天气'
                : '夜灯'}
          </legend>
          {section !== 'dayNight' && (
            <label>
              <input
                type="checkbox"
                aria-label={section === 'weather' ? '启用天气' : '启用夜灯'}
                checked={value[section] !== null}
                onChange={(e) =>
                  onChange({
                    ...value,
                    [section]: e.target.checked
                      ? defaultEnvironment()[section]
                      : null,
                  })
                }
              />
              启用{section === 'weather' ? '天气' : '夜灯'}
            </label>
          )}
          {value[section] && (
            <div className="environment-parameters">
              {ENVIRONMENT_FIELDS[section]
                .filter((f) => f.name !== 'version')
                .map((field) => {
                  const inputLabel =
                    (section === 'dayNight'
                      ? '昼夜'
                      : section === 'weather'
                        ? '天气'
                        : '夜灯') +
                    ' · ' +
                    labels[field.name];
                  const options = (field.constraints as { enum?: string[] })
                    .enum;
                  const change = (next: string | number) =>
                    onChange({
                      ...value,
                      [section]: { ...value[section], [field.name]: next },
                    });
                  return (
                    <label key={field.name}>
                      {labels[field.name]}
                      {options ? (
                        <select
                          aria-label={inputLabel}
                          value={value[section]![field.name]}
                          onChange={(e) => change(e.target.value)}
                        >
                          {options.map((o) => (
                            <option key={o} value={o}>
                              {{
                                clear: '晴天',
                                overcast: '阴天',
                                rain: '雨天',
                                cycle: '循环',
                              }[o] ?? o}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="number"
                          aria-label={inputLabel}
                          value={value[section]![field.name]}
                          min={
                            (field.constraints as { minimum: number }).minimum
                          }
                          max={
                            (field.constraints as { maximum: number }).maximum
                          }
                          step={
                            [
                              'periodTicks',
                              'anchorTick',
                              'seed',
                              'dropCount',
                            ].includes(field.name)
                              ? 1
                              : 'any'
                          }
                          onChange={(e) =>
                            change(
                              e.target.value === ''
                                ? ''
                                : Number(e.target.value),
                            )
                          }
                        />
                      )}
                    </label>
                  );
                })}
            </div>
          )}
        </fieldset>
      ))}
    </div>
  );
}
