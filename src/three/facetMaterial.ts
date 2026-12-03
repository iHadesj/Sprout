// Material das árvores e da ilha: facetado (flatShading), com a cor vinda de cada vértice.
// O low poly aqui é proposital, então o shader realça as facetas em vez de escondê-las:
// - um fio de luz nas arestas de cada triângulo (atributo "bary" do MeshBuilder);
// - brilho de contorno (fresnel): as bordas viradas pro lado contrário da câmera acendem;
// - vento: o topo balança e a base fica parada, cada árvore com sua própria fase; por cima,
//   rajadas: uma onda larga que atravessa a ilha na direção do vento e deita tudo um pouco
//   pro mesmo lado quando passa (campo de verdade "ondula", não treme cada tufo sozinho);
// - contraluz nas folhas: com o sol atrás da folha, ela acende verde-amarelada, como luz
//   atravessando uma folha fina (só nas partes "leafy", e só nos materiais que pedem);
// - dissolver no papel: abaixo de certa altura, a cor vai virando a cor da página (a terra
//   embaixo da ilha some como uma aquarela, em vez de terminar num bico duro);
// - grão de papel: o mesmo ruído fraco do fundo da página (`--grain`), por cima da cor final.
//   É calculado pela posição na tela, não no objeto: a ilha gira e o grão fica parado, como
//   tinta impressa numa folha. Sem isso a ilha parecia colada na página, lisa demais.
//
// O código extra é injetado no MeshStandardMaterial do three (onBeforeCompile), então luz,
// sombra e neblina continuam funcionando. A grama usa a versão Lambert do mesmo material:
// sem o brilho especular (que capim nem tem), a luz custa bem menos por pixel, e são milhares
// de lâminas cobrindo a ilha. Na cor ele ainda faz:
// dessaturar (murchar), puxar pro bege (seca), amarelar (jardim esquecido) e brilhar (cresceu).
import { Color, DoubleSide, FrontSide, MeshLambertMaterial, MeshStandardMaterial, Vector3, type Side } from 'three'

export interface FacetUniforms {
  /** 1 = cores normais, 0 = tudo cinza */
  uSaturation: { value: number }
  /** quanto as cores puxam pro bege seco (árvore morta) */
  uDry: { value: number }
  /** folhas amarelando (jardim sem sessão há 3 dias) */
  uYellow: { value: number }
  /** cor da estação: multiplica a cor das partes com folha (outono puxa pro vermelho) */
  uSeason: { value: Color }
  /** quanto da cor da estação entra (0 = copa na cor da espécie) */
  uSeasonMix: { value: number }
  /** brilho extra (troca de estágio) */
  uGlow: { value: number }
  /** relógio do vento, em segundos (parado se "reduzir movimento") */
  uTime: { value: number }
  /** quanto o vento entorta: deslocamento = uWind * altura² */
  uWind: { value: number }
  /** força do fio de luz nas arestas (0 = sem) */
  uEdge: { value: number }
  /** cor (já multiplicada pela força) do brilho de contorno */
  uRim: { value: Color }
  /** altura (no mundo) em que a cor já virou papel, e em que ainda está inteira */
  uFadeLo: { value: number }
  uFadeHi: { value: number }
  /** cor do papel em que a terra se dissolve (padrão: o papel da prancha) */
  uPaper: { value: Vector3 }
  /** força do grão de papel (0 = liso) */
  uGrain: { value: number }
  /** 1 ÷ densidade de pixels da tela: o grão fica do mesmo tamanho em tela comum e retina */
  uGrainScale: { value: number }
  /** direção de onde o sol vem (no mundo, normalizada) */
  uSunDir: { value: Vector3 }
  /** cor do sol já multiplicada pela força dele */
  uSunColor: { value: Color }
  /** quanto a luz atravessa as folhas quando o sol está atrás (0 = nada) */
  uTranslucency: { value: number }
  /** onde o mouse está sobre a ilha (no mundo) */
  uPointer: { value: Vector3 }
  /** o mouse está em cima da ilha (0 a 1, com transição) */
  uTouch: { value: number }
  /** agito: sobe quando o mouse anda e acalma sozinho (0 a 1) */
  uStir: { value: number }
  /** quanto o capim se abre em volta do mouse (deslocamento = uPart * altura: deita por igual) */
  uPart: { value: number }
  /** quanto a copa chacoalha com o mouse passando por ela */
  uRustle: { value: number }
}

/** Cor do papel da prancha (--paper-card), já no espaço de cor da tela. */
const PAPER = new Vector3(0xf8, 0xf4, 0xea).divideScalar(255)

/**
 * Força do grão: a mesma do `--grain` do fundo da página (tokens.css, alfa 0.09), pra ilha e o
 * papel em volta terem a mesma textura.
 */
export const GRAIN = 0.09

/** A cena desenha com densidade entre 1 e 2 (`dpr={[1, 2]}` no Canvas). */
function grainScale(): number {
  const ratio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
  return 1 / Math.min(Math.max(ratio, 1), 2)
}

export type FacetMaterial = (MeshStandardMaterial | MeshLambertMaterial) & {
  userData: {
    uniforms: FacetUniforms
    /** força do brilho de contorno, guardada pra poder trocar só a cor dele depois */
    rimStrength: number
  }
}

interface FacetOptions {
  side?: Side
  saturation?: number
  dry?: number
  roughness?: number
  wind?: number
  edge?: number
  rim?: number
  /** luz difusa só (sem especular): mais barata, pra grama e folhagem baixa */
  lambert?: boolean
  /** contraluz nas folhas (0 = desligado) */
  translucency?: number
  /** o capim se abre em volta do mouse (ver uPart) */
  part?: number
  /** a copa chacoalha com o mouse passando (ver uRustle) */
  rustle?: number
}

/** Sol do meio-dia, pra quem não passa a luz da hora (login, viveiro). */
const NOON_SUN = new Vector3(0.34, 0.81, 0.47).normalize()

/** Cor do brilho de contorno de dia: luz quente batendo de raspão na borda das folhas. */
export const RIM_DAY = '#fff0cc'
/** À noite o mesmo contorno vira luar: com o quente, a cena noturna parecia só escura. */
export const RIM_NIGHT = '#cfdcff'

const RIM = new Color(RIM_DAY)

/** Troca a cor do brilho de contorno mantendo a força com que o material foi criado. */
export function setRimTint(material: FacetMaterial, color: string) {
  material.userData.uniforms.uRim.value.set(color).multiplyScalar(material.userData.rimStrength)
}

export function createFacetMaterial(options: FacetOptions = {}): FacetMaterial {
  const uniforms: FacetUniforms = {
    uSaturation: { value: options.saturation ?? 1 },
    uDry: { value: options.dry ?? 0 },
    uYellow: { value: 0 },
    uSeason: { value: new Color(1, 1, 1) },
    uSeasonMix: { value: 0 },
    uGlow: { value: 0 },
    uTime: { value: 0 },
    uWind: { value: options.wind ?? 0 },
    uEdge: { value: options.edge ?? 0.3 },
    uRim: { value: RIM.clone().multiplyScalar(options.rim ?? 0.2) },
    uFadeLo: { value: -1e4 },
    uFadeHi: { value: -1e4 + 1 },
    uPaper: { value: PAPER.clone() },
    uGrain: { value: GRAIN },
    uGrainScale: { value: grainScale() },
    uSunDir: { value: NOON_SUN.clone() },
    uSunColor: { value: new Color('#ffe6bd').multiplyScalar(2.9) },
    uTranslucency: { value: options.translucency ?? 0 },
    uPointer: { value: new Vector3() },
    uTouch: { value: 0 },
    uStir: { value: 0 },
    uPart: { value: options.part ?? 0 },
    uRustle: { value: options.rustle ?? 0 },
  }

  const material = (
    options.lambert
      ? new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: options.side ?? FrontSide })
      : new MeshStandardMaterial({
          vertexColors: true,
          flatShading: true,
          roughness: options.roughness ?? 0.85,
          metalness: 0,
          side: options.side ?? FrontSide,
        })
  ) as FacetMaterial
  material.userData.uniforms = uniforms
  material.userData.rimStrength = options.rim ?? 0.2

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float leafy;
attribute vec3 bary;
varying float vLeafy;
varying vec3 vBary;
varying float vFacetY;
uniform float uTime;
uniform float uWind;
uniform vec3 uPointer;
uniform float uTouch;
uniform float uStir;
uniform float uPart;
uniform float uRustle;
// direção do vento no chão (as rajadas vêm de lá)
const vec2 FACET_WIND_DIR = vec2(0.83, 0.55);`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vLeafy = leafy;
vBary = bary;
// vento: a fase vem da posição da árvore no mundo, então cada uma balança de um jeito
vec3 windOrigin = vec3(0.0);
#ifdef USE_INSTANCING
windOrigin = instanceMatrix[3].xyz;
#endif
windOrigin = (modelMatrix * vec4(windOrigin, 1.0)).xyz;
float windPhase = windOrigin.x * 1.7 + windOrigin.z * 1.3;
float windBend = uWind * max(position.y, 0.0) * max(position.y, 0.0);
// rajada: onda larga e lenta que anda pela ilha (0 = calmaria, 1 = a rajada passando aqui)
float windGust = 0.5 + 0.5 * sin(uTime * 0.7 - dot(windOrigin.xz, FACET_WIND_DIR) * 0.9);
windGust = 0.35 + 0.65 * windGust * windGust;
transformed.x += (sin(uTime * 1.3 + windPhase) + 0.3 * sin(uTime * 3.7 + windPhase * 1.9)) * windBend * windGust;
transformed.z += cos(uTime * 1.05 + windPhase * 0.8) * windBend * 0.6 * windGust;
// e deita tudo um pouco pro mesmo lado. O deslocamento é no espaço do objeto, e cada tufo ou
// árvore está girado: a direção do vento no mundo é desfeita pela rotação dele.
mat3 windFrame = mat3(modelMatrix);
#ifdef USE_INSTANCING
windFrame = windFrame * mat3(instanceMatrix);
#endif
vec3 windLocal = transpose(windFrame) * vec3(FACET_WIND_DIR.x, 0.0, FACET_WIND_DIR.y);
windLocal.y = 0.0;
transformed += normalize(windLocal + vec3(1e-5)) * windBend * windGust * 0.7;
// mão passando por cima: o capim deita pra longe do mouse (como passar a mão num gramado) e
// a copa perto dele chacoalha conforme o mouse anda (parado em cima, ela acalma). Só as partes
// com folha chacoalham; o tronco fica firme. Desligado (uTouch e uStir em 0) fora da Início.
if (uTouch + uStir > 0.001) {
  float tall = max(position.y, 0.0);
  vec4 touchWorld = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  touchWorld = instanceMatrix * touchWorld;
  #endif
  touchWorld = modelMatrix * touchWorld;
  vec2 away = touchWorld.xz - uPointer.xz;
  float near = 1.0 - smoothstep(0.0, 1.0, length(away));
  vec3 awayLocal = transpose(windFrame) * vec3(away.x, 0.0, away.y);
  awayLocal.y = 0.0;
  // inclinação proporcional à altura (não ao quadrado, como o vento): a lâmina inteira deita
  // pro lado, então capim curto e alto abrem no mesmo ângulo; e achata um pouco
  float press = uPart * uTouch * near;
  transformed += normalize(awayLocal + vec3(1e-5)) * press * tall;
  transformed.y -= press * 0.4 * tall;
  float nearTree = 1.0 - smoothstep(0.5, 1.7, length(windOrigin.xz - uPointer.xz));
  float shake = uRustle * uStir * nearTree * leafy * tall;
  transformed.x += sin(uTime * 23.0 + windPhase * 3.1) * shake;
  transformed.z += cos(uTime * 19.0 + windPhase * 2.3) * shake * 0.7;
}
vec4 facetWorld = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
facetWorld = instanceMatrix * facetWorld;
#endif
vFacetY = (modelMatrix * facetWorld).y;`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vLeafy;
varying vec3 vBary;
uniform float uSaturation;
uniform float uDry;
uniform float uYellow;
uniform vec3 uSeason;
uniform float uSeasonMix;
uniform float uGlow;
uniform float uEdge;
uniform vec3 uRim;
uniform float uFadeLo;
uniform float uFadeHi;
uniform vec3 uPaper;
uniform float uGrain;
uniform float uGrainScale;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uTranslucency;
varying float vFacetY;
// grão de papel: ruído de valor em 3 camadas (fina, mais fina, finíssima), parecido com o
// feTurbulence do --grain. Devolve de 0 a 1, em média 0.5.
float facetHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float facetValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = facetHash(i);
  float b = facetHash(i + vec2(1.0, 0.0));
  float c = facetHash(i + vec2(0.0, 1.0));
  float d = facetHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float facetGrain(vec2 px) {
  return (0.5 * facetValueNoise(px * 0.85)
        + 0.25 * facetValueNoise(px * 1.7 + 17.0)
        + 0.125 * facetValueNoise(px * 3.4 + 41.0)) / 0.875;
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 facetColor = diffuseColor.rgb;
// estação do ano: só as partes com folha mudam de cor (o tronco fica igual). A folha é
// repintada pelo brilho dela vezes a cor da estação: o claro-escuro de cada folha continua,
// mas a cor vira mesmo a da estação (só multiplicar não tirava o verde do verde).
float facetLeafLuma = dot(facetColor, vec3(0.3, 0.6, 0.1));
facetColor = mix(facetColor, clamp(facetLeafLuma * uSeason, 0.0, 1.0), uSeasonMix * vLeafy);
// folhas amarelam quando o jardim fica esquecido
vec3 facetYellow = vec3(dot(facetColor, vec3(0.75, 0.55, 0.0)), dot(facetColor, vec3(0.55, 0.55, 0.0)), facetColor.b * 0.4);
facetColor = mix(facetColor, facetYellow, uYellow * vLeafy);
// fio de luz nas arestas: distância até a aresta mais próxima, com largura de ~1 pixel
float facetEdgeDist = min(min(vBary.x, vBary.y), vBary.z);
float facetEdge = 1.0 - smoothstep(0.0, fwidth(facetEdgeDist) * 1.3, facetEdgeDist);
facetColor = mix(facetColor, facetColor * 1.35 + vec3(0.045, 0.04, 0.025), facetEdge * uEdge);
float facetLuma = dot(facetColor, vec3(0.299, 0.587, 0.114));
facetColor = mix(vec3(facetLuma), facetColor, uSaturation);
facetColor = mix(facetColor, vec3(facetLuma) * vec3(1.05, 0.95, 0.78), uDry);
diffuseColor.rgb = facetColor;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
float facetFresnel = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.6);
totalEmissiveRadiance += facetColor * uGlow * 0.35 + (uRim + facetColor * 0.6 * length(uRim)) * facetFresnel;
// contraluz: olhando pro lado do sol através da folha, ela acende (folha fina deixa passar
// luz). Mais forte na face virada pro lado contrário do sol, que é a que recebe a luz passada.
if (uTranslucency > 0.0) {
  vec3 facetSun = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
  float facetBehind = pow(clamp(dot(-normalize(vViewPosition), facetSun), 0.0, 1.0), 3.0);
  float facetThrough = 0.4 + 0.6 * clamp(0.5 - 0.5 * dot(normal, facetSun), 0.0, 1.0);
  totalEmissiveRadiance += facetColor * vec3(1.0, 1.12, 0.55) * uSunColor * (uTranslucency * vLeafy * facetBehind * facetThrough);
}`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
gl_FragColor.rgb = mix(uPaper, gl_FragColor.rgb, smoothstep(uFadeLo, uFadeHi, vFacetY));
// grão: multiplica pela cor da "tinta" do --grain (0.25, 0.2, 0.12) dividida pela do papel.
// Sobre o papel isso dá exatamente o --grain; sobre o verde, escurece do mesmo jeito.
gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.26, 0.21, 0.13), uGrain * facetGrain(gl_FragCoord.xy * uGrainScale));`,
      )
  }
  // todos os materiais facetados compartilham o mesmo programa de shader
  material.customProgramCacheKey = () => 'sprout-facet'
  return material
}

/** Árvores e brotos: folhas são superfícies finas (aparecem dos dois lados) e balançam. */
export function createPlantMaterial(): FacetMaterial {
  return createFacetMaterial({ side: DoubleSide, wind: 0.045, edge: 0.55, rim: 0.32, roughness: 0.6, translucency: 0.22, rustle: 0.04 })
}

/** Põe a luz da hora (direção, cor e força do sol) num material, pro contraluz das folhas. */
export function setSun(material: FacetMaterial, direction: { x: number; y: number; z: number }, color: string, intensity: number) {
  const u = material.userData.uniforms
  u.uSunDir.value.set(direction.x, direction.y, direction.z).normalize()
  u.uSunColor.value.set(color).multiplyScalar(intensity)
}

/** Árvore morta: mesma forma, em bege seco e quase sem cor, parada. */
export function createDeadPlantMaterial(): FacetMaterial {
  return createFacetMaterial({ side: DoubleSide, saturation: 0.2, dry: 0.6, edge: 0.35, rim: 0.15 })
}
