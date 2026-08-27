import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as THREE from 'three';

// --- CUSTOM HOOKS (Optimized for 60fps) ---

const useSmoothScrollRef = () => {
  const scrollY = useRef(0);
  const targetY = useRef(0);

  useEffect(() => {
    const handleScroll = () => {
      targetY.current = window.scrollY;
    };
    window.addEventListener('scroll', handleScroll, { passive: true });

    let rafId: number;
    const update = () => {
      scrollY.current += (targetY.current - scrollY.current) * 0.08;
      rafId = requestAnimationFrame(update);
    };
    update();

    return () => {
      window.removeEventListener('scroll', handleScroll);
      cancelAnimationFrame(rafId);
    };
  }, []);

  return scrollY;
};

// --- REACT-BITS STYLE COMPONENTS ---

const ScrambleText = ({ text, delay = 0, className = '' }: { text: string; delay?: number; className?: string }) => {
  const [displayText, setDisplayText] = useState('');
  const elementRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const chars = '!<>-_\\/[]{}—=+*^?#________';
    let frameRequest: number;
    let startDelayTimeout: ReturnType<typeof setTimeout>;

    const animate = () => {
      let iteration = 0;
      const originalText = text;
      const maxIterations = originalText.length;

      const loop = () => {
        setDisplayText(
          originalText
            .split('')
            .map((_, index) => {
              if (index < iteration) return originalText[index];
              return chars[Math.floor(Math.random() * chars.length)];
            })
            .join('')
        );

        if (iteration < maxIterations) {
          iteration += 1 / 3;
          frameRequest = requestAnimationFrame(loop);
        } else {
          setDisplayText(originalText);
        }
      };
      loop();
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          startDelayTimeout = setTimeout(animate, delay);
          observer.disconnect();
        }
      },
      { threshold: 0.1 }
    );

    if (elementRef.current) observer.observe(elementRef.current);

    return () => {
      observer.disconnect();
      clearTimeout(startDelayTimeout);
      cancelAnimationFrame(frameRequest);
    };
  }, [text, delay]);

  return (
    <span ref={elementRef} className={className} style={{ display: 'inline-block' }}>
      {displayText || text.replace(/./g, '_')}
    </span>
  );
};

const SplitTextReveal = ({
  children,
  delay = 0,
  className = '',
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1 }
    );

    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  const lines = typeof children === 'string' ? children.split('\n') : [children];

  return (
    <div ref={containerRef} className={className}>
      {lines.map((line, i) => (
        <div key={i} style={{ overflow: 'hidden', paddingBottom: '8px' }}>
          <div
            style={{
              transform: isVisible ? 'translateY(0%)' : 'translateY(100%)',
              opacity: isVisible ? 1 : 0,
              transition: `transform 1s cubic-bezier(0.16, 1, 0.3, 1) ${delay + i * 100}ms, opacity 1s ease-out ${delay + i * 100}ms`,
            }}
          >
            {line}
          </div>
        </div>
      ))}
    </div>
  );
};

// --- WEBGL CORE ---

const WebGLScene = ({ scrollRef }: { scrollRef: React.MutableRefObject<number> }) => {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = mountRef.current!;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x010402, 0.03);

    const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 4, 15);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);

    const geo = new THREE.PlaneGeometry(60, 60, 250, 250);
    geo.rotateX(-Math.PI / 2);

    const vertexShader = `
      uniform float uTime;
      uniform float uThreatLevel;
      varying vec2 vUv;
      varying float vElevation;

      vec3 permute(vec3 x) { return mod(((x*34.0)+1.0)*x, 289.0); }
      float snoise(vec2 v){
        const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
        vec2 i  = floor(v + dot(v, C.yy) );
        vec2 x0 = v -   i + dot(i, C.xx);
        vec2 i1; i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
        vec4 x12 = x0.xyxy + C.xxzz; x12.xy -= i1;
        i = mod(i, 289.0);
        vec3 p = permute( permute( i.y + vec3(0.0, i1.y, 1.0 )) + i.x + vec3(0.0, i1.x, 1.0 ));
        vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
        m = m*m ; m = m*m ;
        vec3 x = 2.0 * fract(p * C.www) - 1.0;
        vec3 h = abs(x) - 0.5; vec3 ox = floor(x + 0.5); vec3 a0 = x - ox;
        m *= 1.79284291400159 - 0.85373472095314 * ( a0*a0 + h*h );
        vec3 g; g.x  = a0.x  * x0.x  + h.x  * x0.y; g.yz = a0.yz * x12.xz + h.yz * x12.yw;
        return 130.0 * dot(m, g);
      }

      void main() {
        vUv = uv;
        float noise = snoise(vec2(position.x * 0.08 + uTime * 0.15, position.z * 0.08 - uTime * 0.25));
        float elevation = noise * (1.2 + uThreatLevel * 4.0);
        vElevation = elevation;
        vec3 newPosition = position;
        newPosition.y += elevation;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(newPosition, 1.0);
        gl_PointSize = 1.5;
      }
    `;

    const fragmentShader = `
      uniform float uTime;
      uniform vec3 uColorSecurePrimary;
      uniform vec3 uColorSecureSecondary;
      uniform vec3 uColorThreatPrimary;
      uniform vec3 uColorThreatSecondary;
      uniform float uThreatLevel;
      varying vec2 vUv;
      varying float vElevation;

      void main() {
        vec3 secureGradient = mix(uColorSecurePrimary, uColorSecureSecondary, vUv.y);
        vec3 threatGradient = mix(uColorThreatPrimary, uColorThreatSecondary, vUv.y);
        vec3 baseColor = mix(secureGradient, threatGradient, uThreatLevel);
        float intensity = smoothstep(0.0, 1.5 + uThreatLevel * 3.0, vElevation);
        vec3 finalColor = mix(baseColor * 0.3, baseColor * 2.0, intensity);
        float grid = max(
          step(0.98, fract(vUv.x * 60.0)),
          step(0.98, fract(vUv.y * 60.0))
        );
        float edgeFade = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x) * smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.8, vUv.y);
        gl_FragColor = vec4(finalColor * grid * 2.5, (1.0 - (vElevation * 0.05)) * edgeFade * 0.8);
      }
    `;

    const uniforms = {
      uTime: { value: 0 },
      uThreatLevel: { value: 0.0 },
      uColorSecurePrimary: { value: new THREE.Color('#00e5ff') },
      uColorSecureSecondary: { value: new THREE.Color('#00ff88') },
      uColorThreatPrimary: { value: new THREE.Color('#ff2244') },
      uColorThreatSecondary: { value: new THREE.Color('#ff8800') },
    };

    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
      transparent: true,
      wireframe: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const mesh = new THREE.Mesh(geo, material);
    scene.add(mesh);

    const clock = new THREE.Clock();
    let mouseX = 0;

    const onMouseMove = (e: MouseEvent) => {
      mouseX = (e.clientX / window.innerWidth) * 2 - 1;
    };
    window.addEventListener('mousemove', onMouseMove);

    const animate = () => {
      const time = clock.getElapsedTime();
      uniforms.uTime.value = time;

      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      const progress = maxScroll > 0 ? Math.max(0, Math.min(1, scrollRef.current / maxScroll)) : 0;

      let targetY = 4, targetZ = 15, targetRotX = -0.2, targetRotY = 0, targetRotZ = 0, targetThreat = 0;

      if (progress < 0.2) {
        targetY = 4; targetZ = 15; targetRotX = -0.2; targetThreat = 0;
      } else if (progress < 0.4) {
        targetY = 1; targetZ = 6; targetRotX = 0.1; targetThreat = 1.0;
        camera.position.x = (Math.random() - 0.5) * 0.05;
      } else if (progress < 0.6) {
        targetY = 6; targetZ = 8; targetRotX = -0.4; targetRotY = 0.3; targetThreat = 0.6;
      } else if (progress < 0.8) {
        targetY = 14; targetZ = 0; targetRotX = -Math.PI / 2; targetRotZ = progress * 2.0; targetThreat = 0.0;
      } else {
        targetY = 2; targetZ = 20; targetRotX = -0.05; targetThreat = 0.0;
      }

      const lerpSpeed = 0.04;
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetY, lerpSpeed);
      camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetZ, lerpSpeed);
      camera.rotation.x = THREE.MathUtils.lerp(camera.rotation.x, targetRotX, lerpSpeed);
      camera.rotation.y = THREE.MathUtils.lerp(camera.rotation.y, targetRotY, lerpSpeed);
      camera.rotation.z = THREE.MathUtils.lerp(camera.rotation.z, targetRotZ, lerpSpeed);

      if (progress < 0.2 || progress >= 0.4) {
        camera.position.x = THREE.MathUtils.lerp(camera.position.x, 0, 0.1);
      }

      camera.position.x += (mouseX * 1.5 - camera.position.x) * 0.05;
      uniforms.uThreatLevel.value = THREE.MathUtils.lerp(uniforms.uThreatLevel.value, targetThreat, 0.05);

      renderer.render(scene, camera);
      requestAnimationFrame(animate);
    };

    animate();

    const handleResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('resize', handleResize);
      container.removeChild(renderer.domElement);
      geo.dispose();
      material.dispose();
    };
  }, [scrollRef]);

  return <div ref={mountRef} style={{ position: 'fixed', top: 0, left: 0, zIndex: 0, pointerEvents: 'none' }} />;
};

// --- MICRO-COMPONENTS ---

const Metric = ({ label, value, threat }: { label: string; value: string; threat?: boolean }) => (
  <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '1rem' }}>
    <div style={{ fontFamily: "'Share Tech Mono', monospace", fontSize: '0.7rem', color: 'rgba(255,255,255,0.4)', letterSpacing: '0.1em', marginBottom: '0.5rem' }}>{label}</div>
    <div style={{ fontFamily: "'Share Tech Mono', monospace", fontSize: '1.2rem', color: threat ? '#ff2244' : '#00ff88' }}>{value}</div>
  </div>
);

const ArchCard = ({ num, title, desc }: { num: string; title: string; desc: string }) => (
  <div style={{ background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(0,229,255,0.1)', padding: '2rem', borderRadius: '8px' }}>
    <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '2.5rem', color: 'rgba(0,229,255,0.2)', lineHeight: 1, marginBottom: '1rem' }}>{num}</div>
    <div style={{ fontFamily: "'Share Tech Mono', monospace", fontSize: '0.9rem', color: '#00e5ff', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '1rem' }}>{title}</div>
    <div style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.5)', lineHeight: 1.6 }}>{desc}</div>
  </div>
);

const PricingCard = ({
  title,
  price,
  events,
  features,
  isFeatured,
}: {
  title: string;
  price: string;
  events: string;
  features: string[];
  isFeatured?: boolean;
}) => (
  <div
    style={{
      background: isFeatured ? 'rgba(0,255,136,0.05)' : 'rgba(0,0,0,0.4)',
      border: `1px solid ${isFeatured ? 'rgba(0,255,136,0.4)' : 'rgba(255,255,255,0.1)'}`,
      padding: '3rem 2rem',
      borderRadius: '12px',
      position: 'relative',
    }}
  >
    {isFeatured && (
      <div style={{ position: 'absolute', top: '-10px', left: '50%', transform: 'translateX(-50%)', background: 'linear-gradient(90deg, #00ff88, #00e5ff)', color: '#010402', padding: '4px 12px', fontSize: '0.7rem', fontFamily: "'Share Tech Mono', monospace", fontWeight: 'bold', borderRadius: '10px' }}>
        MOST POPULAR
      </div>
    )}
    <div style={{ fontFamily: "'Share Tech Mono', monospace", fontSize: '0.9rem', color: isFeatured ? '#00ff88' : 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.2em', marginBottom: '1rem' }}>{title}</div>
    <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '4rem', color: '#fff', lineHeight: 1, marginBottom: '0.5rem' }}>{price}</div>
    <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.4)', marginBottom: '2rem', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '1rem' }}>{events}</div>
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', textAlign: 'left', marginBottom: '2rem' }}>
      {features.map((f, i) => (
        <div key={i} style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.7)', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ color: isFeatured ? '#00ff88' : '#00e5ff' }}>→</span> {f}
        </div>
      ))}
    </div>
    <Link
      to="/login"
      style={{ ...styles.btn, ...(isFeatured ? styles.btnPrimary : styles.btnSecondary), width: '100%', boxSizing: 'border-box' as const }}
    >
      {isFeatured ? 'START FREE TRIAL' : 'GET STARTED'}
    </Link>
  </div>
);

// --- INLINE STYLES ---

const styles = {
  container: { position: 'relative' as const },
  grainOverlay: {
    position: 'fixed' as const, inset: 0, zIndex: 1, pointerEvents: 'none' as const, opacity: 0.05,
    backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`,
  },
  ambientGlow: { position: 'fixed' as const, inset: 0, zIndex: 1, pointerEvents: 'none' as const, transition: 'background 1s ease' },
  nav: { position: 'fixed' as const, top: 0, width: '100%', padding: '2rem 4vw', display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 100, boxSizing: 'border-box' as const },
  logo: { fontFamily: "'Bebas Neue', sans-serif", fontSize: '1.5rem', letterSpacing: '0.2em' },
  navLink: { fontFamily: "'Share Tech Mono', monospace", fontSize: '0.75rem', color: 'rgba(255,255,255,0.6)', textDecoration: 'none', letterSpacing: '0.1em', transition: 'color 0.2s' },
  main: { position: 'relative' as const, zIndex: 10 },
  section: { minHeight: '100vh', display: 'flex', flexDirection: 'column' as const, justifyContent: 'center', padding: '6rem 10vw', boxSizing: 'border-box' as const },
  contentWrapper: { maxWidth: '1000px', width: '100%' },
  monoLabel: { fontFamily: "'Share Tech Mono', monospace", color: 'rgba(255,255,255,0.4)', letterSpacing: '0.2em', fontSize: '0.8rem', marginBottom: '2rem', display: 'flex', alignItems: 'center', gap: '1rem' },
  h1: { fontFamily: "'Bebas Neue', sans-serif", fontSize: 'clamp(3.5rem, 8vw, 8rem)', lineHeight: 0.85, margin: '0 0 2rem 0', letterSpacing: '0.02em' },
  h2: { fontFamily: "'Bebas Neue', sans-serif", fontSize: 'clamp(2.5rem, 5vw, 5rem)', lineHeight: 0.9, margin: '0 0 2rem 0', letterSpacing: '0.02em' },
  heroTextContainer: { fontSize: '1.1rem', lineHeight: 1.6, color: 'rgba(255,255,255,0.6)', maxWidth: '600px', fontWeight: 300 },
  btn: { fontFamily: "'Share Tech Mono', monospace", fontSize: '0.8rem', letterSpacing: '0.2em', padding: '1rem 2rem', borderRadius: '4px', textDecoration: 'none', textAlign: 'center' as const, display: 'inline-block', transition: 'all 0.3s ease', cursor: 'pointer' },
  btnPrimary: { background: 'linear-gradient(90deg, #00ff88, #00e5ff)', color: '#010402', fontWeight: 'bold', border: 'none', boxShadow: '0 0 20px rgba(0,255,136,0.3)' },
  btnSecondary: { background: 'rgba(255,255,255,0.05)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)', backdropFilter: 'blur(4px)' },
  glassPanel: { width: '100%', maxWidth: '800px', background: 'rgba(10,5,5,0.4)', backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)', border: '1px solid', padding: 'clamp(2rem, 5vw, 4rem)', borderRadius: '16px', boxShadow: '0 20px 40px rgba(0,0,0,0.5), inset 0 1px 1px rgba(255,255,255,0.1)' },
  dataGrid: { display: 'flex', flexDirection: 'column' as const, gap: '0.5rem' },
  dataRowThreat: { display: 'grid', gridTemplateColumns: '100px 1fr auto', gap: '1rem', padding: '1.2rem', border: '1px solid rgba(255,34,68,0.3)', background: 'rgba(255,34,68,0.05)', fontFamily: "'Share Tech Mono', monospace", fontSize: '0.85rem', alignItems: 'center', borderRadius: '6px' },
  dataRowSecure: { display: 'grid', gridTemplateColumns: '100px 1fr auto', gap: '1rem', padding: '1.2rem', border: '1px solid rgba(0,255,136,0.2)', background: 'rgba(0,255,136,0.02)', fontFamily: "'Share Tech Mono', monospace", fontSize: '0.85rem', alignItems: 'center', borderRadius: '6px' },
  chainGrid: { display: 'flex', flexWrap: 'wrap' as const, gap: '1rem', marginBottom: '3rem' },
  hopBox: { flex: 1, minWidth: '150px', background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(255,255,255,0.1)', padding: '1.5rem', borderRadius: '8px' },
  hopBoxThreat: { background: 'rgba(255,34,68,0.1)', border: '1px solid rgba(255,34,68,0.4)', boxShadow: '0 0 20px rgba(255,34,68,0.2)' },
  hopLabel: { fontFamily: "'Share Tech Mono', monospace", fontSize: '0.65rem', color: 'rgba(255,255,255,0.4)', letterSpacing: '0.1em', marginBottom: '0.5rem' },
  hopVal: { fontFamily: "'Share Tech Mono', monospace", fontSize: '0.9rem', color: '#fff' },
  metricsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '2rem' },
  archGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.5rem' },
  pricingGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '2rem', alignItems: 'center' },
  footer: { borderTop: '1px solid rgba(255,255,255,0.05)', padding: '4rem 10vw', background: 'linear-gradient(to top, #000, transparent)', position: 'relative' as const, zIndex: 10 },
  footerInner: { maxWidth: '1000px', margin: '0 auto', display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '3rem' },
  footerColTitle: { fontFamily: "'Share Tech Mono', monospace", fontSize: '0.7rem', color: 'rgba(255,255,255,0.3)', letterSpacing: '0.2em', marginBottom: '1.5rem' },
  footerLink: { display: 'block', color: 'rgba(255,255,255,0.6)', textDecoration: 'none', fontSize: '0.85rem', marginBottom: '0.8rem', transition: 'color 0.2s' },
};

// --- HOME PAGE COMPONENT ---

export default function HomePage() {
  const scrollRef = useSmoothScrollRef();
  const [threatActive, setThreatActive] = useState(false);

  useEffect(() => {
    const threatSection = document.getElementById('threat-section');
    if (!threatSection) return;
    const observer = new IntersectionObserver(
      ([entry]) => { setThreatActive(entry.isIntersecting); },
      { threshold: 0.3 }
    );
    observer.observe(threatSection);
    return () => observer.disconnect();
  }, []);

  const themePrimary = threatActive ? '#ff2244' : '#00e5ff';
  const themeSecondary = threatActive ? '#ff8800' : '#00ff88';

  return (
    <div style={styles.container}>
      <WebGLScene scrollRef={scrollRef} />

      <div style={styles.grainOverlay} />
      <div style={{ ...styles.ambientGlow, background: `radial-gradient(circle at 50% 50%, ${threatActive ? 'rgba(255,34,68,0.1)' : 'rgba(0,229,255,0.1)'}, transparent 60%)` }} />

      {/* ── Navigation ── */}
      <nav style={styles.nav}>
        <div style={styles.logo}>
          DNS{' '}
          <span style={{ background: `linear-gradient(to right, ${themePrimary}, ${themeSecondary})`, WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent', color: 'transparent', transition: 'all 0.5s ease' }}>
            SENTINEL
          </span>
        </div>

        {/* Left nav links */}
        <div className="nav-links" style={{ display: 'flex', gap: '2rem', alignItems: 'center' }}>
          <a href="#trace" style={styles.navLink}>TRACE</a>
          <a href="#architecture" style={styles.navLink}>ARCHITECTURE</a>
          <a href="#pricing" style={styles.navLink}>PRICING</a>
          <a href="https://github.com/LakshmiSagar570" target="_blank" rel="noreferrer" style={styles.navLink}>GITHUB</a>
        </div>

        {/* Auth buttons — always visible */}
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
          <Link
            to="/auth"
            style={{
              ...styles.navLink,
              padding: '0.5rem 1.2rem',
              border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: '4px',
              background: 'rgba(255,255,255,0.04)',
              backdropFilter: 'blur(6px)',
              transition: 'all 0.2s',
              whiteSpace: 'nowrap' as const,
            }}
          >
            LOG IN
          </Link>
          <Link
            to="/register"
            style={{
              fontFamily: "'Share Tech Mono', monospace",
              fontSize: '0.75rem',
              letterSpacing: '0.1em',
              padding: '0.5rem 1.2rem',
              borderRadius: '4px',
              textDecoration: 'none',
              background: `linear-gradient(90deg, ${themePrimary}, ${themeSecondary})`,
              color: '#010402',
              fontWeight: 'bold',
              transition: 'all 0.5s ease',
              whiteSpace: 'nowrap' as const,
            }}
          >
            SIGN UP
          </Link>
        </div>
      </nav>

      <main style={styles.main}>

        {/* SECTION 1: HERO */}
        <section style={styles.section}>
          <div style={styles.contentWrapper}>
            <div style={styles.monoLabel}>
              <ScrambleText text="// SYSTEM_INITIALIZED [ROC-AUC: 0.9992]" delay={200} />
            </div>

            <h1 style={styles.h1}>
              <SplitTextReveal delay={500}>REAL-TIME DNS</SplitTextReveal>
              <SplitTextReveal delay={600}>
                <span style={{ background: 'linear-gradient(135deg, #00ff88 0%, #00e5ff 100%)', WebkitBackgroundClip: 'text', color: 'transparent' }}>
                  EXFILTRATION
                </span>
              </SplitTextReveal>
              <SplitTextReveal delay={700}>DETECTION.</SplitTextReveal>
            </h1>

            <div style={styles.heroTextContainer}>
              <SplitTextReveal delay={1000}>
                Deploy our standalone agent in minutes. We inspect UDP/53 in real-time
                using an XGBoost + RandomForest ensemble to block data tunneling before
                it ever leaves your infrastructure. No Python required on target.
              </SplitTextReveal>
            </div>

            <div style={{ marginTop: '3rem', display: 'flex', gap: '1rem', animation: 'fadeIn 1s forwards 1.5s', opacity: 0 }}>
              <Link to="/register" style={{ ...styles.btn, ...styles.btnPrimary }}>
                GET STARTED FREE
              </Link>
              <a href="#threat-section" style={{ ...styles.btn, ...styles.btnSecondary }}>
                SEE LIVE DETECTION
              </a>
            </div>
          </div>
        </section>

        {/* SECTION 2: THREAT INTELLIGENCE */}
        <section id="threat-section" style={{ ...styles.section, alignItems: 'center' }}>
          <div style={{ ...styles.glassPanel, borderColor: 'rgba(255, 34, 68, 0.3)' }}>
            <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
              <h2 style={styles.h2}>
                <span style={{ background: 'linear-gradient(135deg, #ff2244 0%, #ff8800 100%)', WebkitBackgroundClip: 'text', color: 'transparent' }}>
                  <ScrambleText text="ANOMALY DETECTED" />
                </span>
              </h2>
              <p style={{ color: 'rgba(255,255,255,0.6)' }}>Neural ensemble has isolated irregular entropy. Physical tracing activated.</p>
            </div>

            <div style={styles.dataGrid}>
              <div style={styles.dataRowThreat}>
                <span style={{ color: '#ff2244', fontSize: '11px', letterSpacing: '0.2em' }}>TUNNEL</span>
                <span style={{ color: '#fff' }}>aGVsbG8.exfil.c2.io</span>
                <span style={{ color: '#ff2244', fontWeight: 'bold' }}>0.9841 // BLOCK</span>
              </div>
              <div style={styles.dataRowThreat}>
                <span style={{ color: '#ff2244', fontSize: '11px', letterSpacing: '0.2em' }}>TUNNEL</span>
                <span style={{ color: '#fff' }}>dGhpcyBp.data-out.xyz</span>
                <span style={{ color: '#ff2244', fontWeight: 'bold' }}>0.9612 // BLOCK</span>
              </div>
              <div style={styles.dataRowThreat}>
                <span style={{ color: '#ff8800', fontSize: '11px', letterSpacing: '0.2em' }}>SUSPECT</span>
                <span style={{ color: '#fff' }}>9k2mZpQr.dnscat.net</span>
                <span style={{ color: '#ff8800', fontWeight: 'bold' }}>0.7230 // ALERT</span>
              </div>
              <div style={styles.dataRowSecure}>
                <span style={{ color: '#00ff88', fontSize: '11px', letterSpacing: '0.2em' }}>CLEAN</span>
                <span style={{ color: '#fff' }}>api.github.com</span>
                <span style={{ color: '#00ff88', opacity: 0.5 }}>0.0312 // PASS</span>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: PATH TRACE */}
        <section id="trace" style={styles.section}>
          <div style={styles.contentWrapper}>
            <div style={styles.monoLabel}><ScrambleText text="// DNS_RESOLUTION_PATH_TRACE" /></div>
            <h2 style={styles.h2}>FOLLOW THE <span style={{ color: '#00ff88' }}>CHAIN</span></h2>

            <div style={styles.chainGrid}>
              {['ORIGIN CLIENT', 'LOCAL RESOLVER', 'RECURSIVE DNS', 'ROOT NS'].map((label, i) => (
                <div key={i} style={styles.hopBox}>
                  <div style={styles.hopLabel}>{label}</div>
                  <div style={styles.hopVal}>SECURE</div>
                </div>
              ))}
              <div style={{ ...styles.hopBox, ...styles.hopBoxThreat }}>
                <div style={{ ...styles.hopLabel, color: '#ff2244' }}>AUTHORITATIVE NS</div>
                <div style={{ ...styles.hopVal, color: '#ff2244' }}>ns1.exfil.c2.io</div>
              </div>
            </div>

            <div style={styles.metricsGrid}>
              <Metric label="TOTAL HOPS" value="5" />
              <Metric label="ANOMALY AT" value="HOP 5" threat />
              <Metric label="ENTROPY" value="4.87 BITS" threat />
              <Metric label="LATENCY" value="< 8 MS" />
              <Metric label="VERDICT" value="DNS TUNNEL" threat />
            </div>
          </div>
        </section>

        {/* SECTION 4: ARCHITECTURE */}
        <section id="architecture" style={styles.section}>
          <div style={styles.contentWrapper}>
            <div style={styles.monoLabel}><ScrambleText text="// DETECTION_PIPELINE" /></div>
            <h2 style={styles.h2}>FOUR LAYERS OF <span style={{ color: '#00e5ff' }}>ANALYSIS</span></h2>

            <div style={styles.archGrid}>
              <ArchCard num="01" title="Capture" desc="Single binary agent deployed on your server. Scapy captures UDP/53." />
              <ArchCard num="02" title="Feature Extraction" desc="20 content features: entropy, bigram frequency, subdomain depth, encoding patterns." />
              <ArchCard num="03" title="ML Ensemble" desc="XGBoost + RandomForest ensemble with per-IP flow model. SHAP explainability." />
              <ArchCard num="04" title="Alert + Block" desc="Alerts in real time. One-click IP block. Severity bucketing. Full audit trail." />
            </div>
          </div>
        </section>

        {/* SECTION 5: PRICING */}
        <section id="pricing" style={styles.section}>
          <div style={{ ...styles.contentWrapper, textAlign: 'center', margin: '0 auto' }}>
            <div style={{ ...styles.monoLabel, justifyContent: 'center', display: 'flex' }}>
              <ScrambleText text="// DEPLOYMENT_MODELS" />
            </div>
            <h2 style={styles.h2}>SIMPLE <span style={{ color: '#00ff88' }}>PRICING</span></h2>
            <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: '14px', marginBottom: '3rem' }}>
              Illustrative model — case study pricing, not an active commercial offering
            </p>

            <div style={styles.pricingGrid}>
              <PricingCard title="Free" price="$0" events="500 events / day" features={['1 agent deployment', 'Real-time alerts', 'Dashboard access']} />
              <PricingCard title="Pro" price="$49" events="10,000 events / day" features={['Unlimited agents', 'Priority support', 'Full API access']} isFeatured />
              <PricingCard title="Enterprise" price="Custom" events="Unlimited events" features={['Unlimited agents', 'Custom thresholds', 'Dedicated support']} />
            </div>
          </div>
        </section>

        {/* SECTION 6: FOOTER */}
        <footer style={styles.footer}>
          <div style={styles.footerInner}>
            <div>
              <div style={{ ...styles.logo, fontSize: '1.2rem', marginBottom: '1rem' }}>
                DNS <span style={{ color: '#00ff88' }}>SENTINEL</span>
              </div>
              <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.8rem', lineHeight: 1.6, maxWidth: '300px' }}>
                Real-time DNS tunneling detection powered by ML ensemble scoring — an independent research prototype.
              </p>
              <p style={{ color: 'rgba(255,255,255,0.3)', fontSize: '0.75rem', marginTop: '1rem', fontFamily: "'Share Tech Mono', monospace" }}>
                Built by{' '}
                <a href="https://github.com/LakshmiSagar570" style={{ color: '#00ff88', textDecoration: 'none' }}>
                  Lakshmi Sagar Seshadri
                </a>
              </p>
            </div>
            <div>
              <div style={styles.footerColTitle}>EXPLORE</div>
              <a href="#threat-section" style={styles.footerLink}>Live Detection</a>
              <a href="#trace" style={styles.footerLink}>Path Trace</a>
              <a href="#architecture" style={styles.footerLink}>How It Works</a>
            </div>
            <div>
              <div style={styles.footerColTitle}>ACCOUNT</div>
              <Link to="/auth" style={styles.footerLink}>Log In</Link>
              <Link to="/register" style={styles.footerLink}>Sign Up</Link>
              <a href="https://github.com/LakshmiSagar570/DNSTunneling" style={styles.footerLink}>Source Code</a>
            </div>
          </div>
        </footer>
      </main>

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Share+Tech+Mono&family=Inter:wght@300;400;600&display=swap');
        body { margin: 0; background: #010402; overflow-x: hidden; color: #fff; font-family: 'Inter', sans-serif; cursor: default; }
        ::-webkit-scrollbar { width: 6px; background: #010402; }
        ::-webkit-scrollbar-thumb { background: rgba(0,255,136,0.3); border-radius: 3px; }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
        @media (max-width: 768px) { .nav-links { display: none !important; } }
      `}</style>
    </div>
  );
}