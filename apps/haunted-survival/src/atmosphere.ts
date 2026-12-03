import * as THREE from "three";
import { LOOKS, type Look, type Weather } from "./game/weather";

/**
 * The sky and light of the moment. Every value eases toward the look of the current weather, so
 * a change from day to rain to night fades in over a couple of seconds instead of jumping.
 * The scene's parts read these values every frame.
 */
export class Atmosphere {
  readonly skyTop = new THREE.Color();
  readonly skyMid = new THREE.Color();
  readonly skyHorizon = new THREE.Color();
  readonly fog = new THREE.Color();
  readonly sunColor = new THREE.Color();
  readonly hemiSky = new THREE.Color();
  readonly hemiGround = new THREE.Color();
  readonly ambientColor = new THREE.Color();
  readonly cloud = new THREE.Color();
  readonly bat = new THREE.Color();
  fogNear = 0;
  fogFar = 0;
  sun = 0;
  moon = 0;
  hemi = 0;
  ambient = 0;
  player = 0;
  rain = 0;
  stars = 0;
  sunVis = 0;
  moonVis = 0;
  cloudOpacity = 0;
  light = 0;
  weather: Weather;
  private readonly tmp = new THREE.Color();

  constructor(weather: Weather) {
    this.weather = weather;
    this.blend(LOOKS[weather], 1);
  }

  /** Eases toward the look of `weather`. `dt` is in seconds. */
  step(dt: number, weather: Weather): void {
    this.weather = weather;
    this.blend(LOOKS[weather], 1 - Math.exp(-Math.max(0, dt) * 1.3));
  }

  private blend(look: Look, k: number): void {
    const c = (target: THREE.Color, hex: string): void => {
      target.lerp(this.tmp.set(hex), k);
    };
    const n = (current: number, target: number): number => current + (target - current) * k;
    c(this.skyTop, look.skyTop);
    c(this.skyMid, look.skyMid);
    c(this.skyHorizon, look.skyHorizon);
    c(this.fog, look.fog);
    c(this.sunColor, look.sunColor);
    c(this.hemiSky, look.hemiSky);
    c(this.hemiGround, look.hemiGround);
    c(this.ambientColor, look.ambientColor);
    c(this.cloud, look.cloud);
    c(this.bat, look.bat);
    this.fogNear = n(this.fogNear, look.fogNear);
    this.fogFar = n(this.fogFar, look.fogFar);
    this.sun = n(this.sun, look.sun);
    this.moon = n(this.moon, look.moon);
    this.hemi = n(this.hemi, look.hemi);
    this.ambient = n(this.ambient, look.ambient);
    this.player = n(this.player, look.player);
    this.rain = n(this.rain, look.rain);
    this.stars = n(this.stars, look.stars);
    this.sunVis = n(this.sunVis, look.sunVis);
    this.moonVis = n(this.moonVis, look.moonVis);
    this.cloudOpacity = n(this.cloudOpacity, look.cloudOpacity);
    this.light = n(this.light, look.light);
  }
}
