import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Search, MapPin, Navigation, RefreshCw, Radio, Globe, Heart, CloudOff, Clock } from 'lucide-react';
import { getWeatherData, getAirQualityData, searchLocations, detectUserLocation, getWeatherDescription } from '../services/weatherApi';
import { getTranslation } from '../services/i18n';
import CurrentWeather from './CurrentWeather';
import WeatherDetails from './WeatherDetails';
import HourlyForecast from './HourlyForecast';
import DailyForecast from './DailyForecast';
import RadarMap from './RadarMap';
import AnimatedBackground from './AnimatedBackground';
import NewsHub from './NewsHub';
import SunMoonTracker from './SunMoonTracker';
import RegionalAlerts from './RegionalAlerts';
import AirQualityPanel from './AirQualityPanel';
import WillItRainWidget from './WillItRainWidget';
import ModelComparison from './ModelComparison';
import WeatherWarningsWidget from './WeatherWarningsWidget';
import HomeNewsFeed from './HomeNewsFeed';
import ErrorBoundary from './ErrorBoundary';

const DEFAULT_LOCATION = { 
  name: "Kochi, Kerala", 
  city: "Kochi",
  state: "Kerala",
  country: "India",
  lat: 9.9312, 
  lon: 76.2673 
};

// Safe GA4 event/pageview helper
function trackGA(type, name, params = {}) {
  if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
    window.gtag(type, name, params);
  }
}

// Mouse-tracking glow effect for all widget panels
function useMouseGlow() {
  useEffect(() => {
    function handleMouseMove(e) {
      document.querySelectorAll('.widget-panel').forEach(panel => {
        const rect = panel.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        panel.style.setProperty('--mouse-x', `${x}px`);
        panel.style.setProperty('--mouse-y', `${y}px`);
      });
    }
    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, []);
}

export default function Dashboard() {
  const [currentTab, setCurrentTab] = useState('Home');
  const [location, setLocation] = useState(() => {
    try {
      const cached = localStorage.getItem('nexus_location');
      return cached ? JSON.parse(cached) : DEFAULT_LOCATION;
    } catch {
      return DEFAULT_LOCATION;
    }
  });
  const [weatherData, setWeatherData] = useState(() => {
    try {
      const cached = localStorage.getItem('nexus_weather');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [airQualityData, setAirQualityData] = useState(() => {
    try {
      const cached = localStorage.getItem('nexus_aqi');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(() => !localStorage.getItem('nexus_weather'));
  const [isSyncing, setIsSyncing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [lastUpdated, setLastUpdated] = useState(() => {
    try {
      const cached = localStorage.getItem('nexus_lastUpdated');
      return cached ? new Date(cached) : null;
    } catch {
      return null;
    }
  });
  const [lang] = useState('en');
  const [showRecents, setShowRecents] = useState(false);
  const [recentSearches, setRecentSearches] = useState(() => {
    try {
      const cached = localStorage.getItem('nexus_recent_searches');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });

  const lastSyncTimeRef = useRef(Date.now());

  useMouseGlow();

  // Auto detect user location on initial load only if no location is already saved
  useEffect(() => {
    try {
      if (localStorage.getItem('nexus_location')) return;
    } catch {
      // ignore storage read errors
    }
    async function initLocation() {
      const userLoc = await detectUserLocation();
      if (userLoc && userLoc.lat && userLoc.lon) {
        setLocation(userLoc);
      }
    }
    initLocation();
  }, []);

  const handleLocateMe = async () => {
    setLoading(true);
    const userLoc = await detectUserLocation();
    if (userLoc && userLoc.lat && userLoc.lon) {
      setLocation(userLoc);
      trackGA('event', 'locate_me', { location_name: userLoc.name });
    } else {
      setLoading(false);
    }
  };

  // Background Auto-Sync Telemetry Fetcher
  const fetchData = useCallback(async (lat, lon, isBackground = false) => {
    if (!isBackground) setLoading(true);
    setIsSyncing(true);
    try {
      const [weather, aq] = await Promise.all([
        getWeatherData(lat, lon),
        getAirQualityData(lat, lon)
      ]);
      
      setWeatherData(prev => {
        const newData = weather !== null ? weather : prev;
        if (newData) localStorage.setItem('nexus_weather', JSON.stringify(newData));
        return newData;
      });
      setAirQualityData(prev => {
        const newData = aq !== null ? aq : prev;
        if (newData) localStorage.setItem('nexus_aqi', JSON.stringify(newData));
        return newData;
      });
      
      if (weather !== null || aq !== null) {
        const now = new Date();
        setLastUpdated(now);
        localStorage.setItem('nexus_lastUpdated', now.toISOString());
        lastSyncTimeRef.current = now.getTime();
      }
    } catch (err) {
      console.warn("Background auto-sync failed:", err);
    } finally {
      setLoading(false);
      setTimeout(() => setIsSyncing(false), 800);
    }
  }, []);

  const lastSyncedLocRef = useRef(null);

  // Initial Fetch & Location Sync
  useEffect(() => {
    if (location.lat && location.lon) {
      localStorage.setItem('nexus_location', JSON.stringify(location));
      
      const isSameLocation = lastSyncedLocRef.current?.lat === location.lat && lastSyncedLocRef.current?.lon === location.lon;
      const cachedLastUpdated = localStorage.getItem('nexus_lastUpdated');
      const timeSinceLastSync = cachedLastUpdated ? Date.now() - new Date(cachedLastUpdated).getTime() : Infinity;
      
      // 5-Minute TTL Cache on Page Reload
      if (!isSameLocation || timeSinceLastSync > 300000) {
        lastSyncedLocRef.current = { lat: location.lat, lon: location.lon };
        fetchData(location.lat, location.lon, false);
      } else {
        setLoading(false); // Data is fresh enough, use cache
      }
    }
  }, [location, fetchData]);

  // 120-Second Real-Time Live Auto-Refresh & Background Interval Sync Engine
  useEffect(() => {
    if (!location.lat || !location.lon) return;

    const AUTO_SYNC_INTERVAL_MS = 120000; // 120 seconds

    const syncInterval = setInterval(() => {
      fetchData(location.lat, location.lon, true);
    }, AUTO_SYNC_INTERVAL_MS);

    // Auto-sync when tab regains focus / user wakes browser window
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const timeSinceLastSync = Date.now() - lastSyncTimeRef.current;
        if (timeSinceLastSync > 30000) { // Sync if last sync was > 30s ago
          fetchData(location.lat, location.lon, true);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(syncInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [location.lat, location.lon, fetchData]);

  // Dynamically update document title, meta description, and social OpenGraph tags per location/weather
  useEffect(() => {
    if (!weatherData?.current || !location?.name) return;

    const temp = Math.round(weatherData.current.temperature_2m * 10) / 10;
    const feels = Math.round((weatherData.current.apparent_temperature || temp) * 10) / 10;
    const humidity = weatherData.current.relative_humidity_2m || 0;
    const wind = Math.round(weatherData.current.wind_speed_10m || 0);
    const descInfo = getWeatherDescription(weatherData.current.weather_code);
    const descText = descInfo?.desc || 'Live Conditions';

    const pageTitle = `${temp}°C ${descText} in ${location.name} — NexusWX Live Weather`;
    const pageDesc = `Live weather forecast in ${location.name}: ${temp}°C, ${descText} (Feels like ${feels}°C, Humidity ${humidity}%, Wind ${wind} km/h). 4-model ensemble forecast & live radar.`;

    document.title = pageTitle;

    let metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', pageDesc);

    let ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', pageTitle);

    let ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content', pageDesc);
  }, [weatherData, location]);

  // Track virtual pageviews in GA4 when switching between Dashboard and News Hub
  useEffect(() => {
    const pagePath = currentTab === 'News' ? '/news' : '/';
    trackGA('event', 'page_view', {
      page_title: currentTab === 'News' ? 'Weather News Hub — NexusWX Live Weather' : document.title,
      page_location: `${window.location.origin}${pagePath}`,
      page_path: pagePath
    });
  }, [currentTab]);

  const searchTimeoutRef = useRef(null);

  const handleSearch = (e) => {
    const value = e.target.value;
    setSearchQuery(value);
    
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    
    if (value.length > 2) {
      searchTimeoutRef.current = setTimeout(async () => {
        try {
          const results = await searchLocations(value);
          setSearchResults(results || []);
        } catch (err) {
          console.error("Search error:", err);
        }
      }, 400); // 400ms debounce
    } else {
      setSearchResults([]);
    }
  };

  const handleSelectLocation = (result) => {
    const newLoc = {
      name: `${result.name}${result.admin1 ? `, ${result.admin1}` : ''}`,
      city: result.name,
      state: result.admin1 || '',
      country: result.country || '',
      lat: result.latitude,
      lon: result.longitude
    };
    setLocation(newLoc);

    setRecentSearches(prev => {
      const filtered = prev.filter(item => Math.abs(item.lat - newLoc.lat) > 0.01 || Math.abs(item.lon - newLoc.lon) > 0.01);
      const updated = [newLoc, ...filtered].slice(0, 5);
      localStorage.setItem('nexus_recent_searches', JSON.stringify(updated));
      return updated;
    });

    setSearchQuery('');
    setSearchResults([]);
    setShowRecents(false);
    trackGA('event', 'select_location', {
      location_name: newLoc.name,
      country: newLoc.country || 'unknown'
    });
  };

  if (loading && !weatherData) {
    return (
      <div className="loader-container">
        <div className="loader"></div>
        <span className="loader-text">Acquiring station telemetry...</span>
      </div>
    );
  }

  if (!loading && !weatherData) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', width: '100vw', backgroundColor: '#050B14', color: '#fff', fontFamily: 'var(--font-ui)', padding: '20px', textAlign: 'center' }}>
        <CloudOff size={64} style={{ color: '#EF4444', marginBottom: '20px', filter: 'drop-shadow(0 0 20px rgba(239,68,68,0.5))' }} />
        <h1 style={{ fontSize: '24px', fontWeight: 600, letterSpacing: '-0.02em', marginBottom: '12px' }}>Telemetry Link Severed</h1>
        <p style={{ color: 'var(--text-secondary)', maxWidth: '400px', lineHeight: 1.6, marginBottom: '30px' }}>
          The weather data sources are currently rate-limited. If you are the administrator, please ensure your <b>WeatherAPI</b> key is added to your production environment variables to enable the failover system.
        </p>
        <button 
          onClick={() => window.location.reload()}
          style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', padding: '10px 24px', borderRadius: '8px', color: '#fff', cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 500, transition: 'all 0.2s ease' }}
          onMouseOver={(e) => e.target.style.background = 'rgba(255,255,255,0.15)'}
          onMouseOut={(e) => e.target.style.background = 'rgba(255,255,255,0.1)'}
        >
          Re-establish Connection
        </button>
      </div>
    );
  }

  const navItems = [
    { id: 'Home', label: 'Dashboard' },
    { id: 'News', label: 'News Hub' },
  ];

  return (
    <>
      <AnimatedBackground 
        weatherCode={weatherData?.current?.weather_code} 
        isDay={weatherData?.current?.is_day} 
      />
      <div className="app-wrapper">
        {/* ── Navigation Header ── */}
        <nav className="top-nav">
          <div className="nav-brand-container">
            <div className="nav-brand" onClick={() => setCurrentTab('Home')} style={{ cursor: 'pointer' }}>
              <img src="/logo.svg" alt="NexusWX Logo" style={{ width: '28px', height: '28px', borderRadius: '6px', filter: 'drop-shadow(0 0 8px rgba(59, 130, 246, 0.5))' }} />
              <span className="nav-brand-text">NexusWX</span>
            </div>

            <div className="nav-links">
              {navItems.map(item => (
                <a key={item.id}
                  className={currentTab === item.id ? 'active' : ''}
                  onClick={() => setCurrentTab(item.id)}
                >{item.label}</a>
              ))}
            </div>
          </div>

          <div className="search-container">
            <div className="search-wrapper">
              <Search className="search-icon" size={14} />
              <input 
                type="text" 
                className="nav-search" 
                placeholder={getTranslation(lang, 'searchPlaceholder')} 
                value={searchQuery}
                onChange={handleSearch}
                onFocus={() => setShowRecents(true)}
                onBlur={() => setTimeout(() => setShowRecents(false), 200)}
              />
              {searchResults.length > 0 && (
                <div style={{ 
                  position: 'absolute', 
                  top: 'calc(100% + 8px)', 
                  left: 0, 
                  width: 'max(100%, 280px)', 
                  zIndex: 99999, 
                  padding: '6px', 
                  maxHeight: '260px', 
                  overflowY: 'auto',
                  background: '#090D16',
                  border: '1px solid rgba(255, 255, 255, 0.22)',
                  borderRadius: '12px',
                  boxShadow: '0 20px 50px rgba(0, 0, 0, 0.95), 0 0 0 1px rgba(59, 130, 246, 0.3)'
                }}>
                  {searchResults.map((res, i) => (
                    <div 
                      key={i} 
                      style={{ 
                        padding: '10px 12px', 
                        cursor: 'pointer', 
                        borderRadius: '8px',
                        display: 'flex', 
                        alignItems: 'center', 
                        gap: '10px',
                        transition: 'all 0.15s ease', 
                        fontSize: '12px',
                        fontFamily: 'var(--font-data)',
                        borderBottom: i < searchResults.length - 1 ? '1px solid rgba(255, 255, 255, 0.05)' : 'none'
                      }}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectLocation(res);
                      }}
                      onMouseOver={(e) => {
                        e.currentTarget.style.backgroundColor = 'rgba(59, 130, 246, 0.2)';
                        e.currentTarget.style.transform = 'translateX(2px)';
                      }}
                      onMouseOut={(e) => {
                        e.currentTarget.style.backgroundColor = 'transparent';
                        e.currentTarget.style.transform = 'translateX(0px)';
                      }}
                    >
                      <MapPin size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                      <div style={{ overflow: 'hidden' }}>
                        <div style={{ fontWeight: 600, color: '#ffffff' }}>{res.name}</div>
                        <div style={{ fontSize: '10px', color: 'rgba(255, 255, 255, 0.65)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: '1px' }}>
                          {res.admin1 ? `${res.admin1}, ` : ''}{res.country || ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {searchResults.length === 0 && showRecents && recentSearches.length > 0 && (
                <div style={{ 
                  position: 'absolute', 
                  top: 'calc(100% + 8px)', 
                  left: 0, 
                  width: 'max(100%, 280px)', 
                  zIndex: 99999, 
                  padding: '6px', 
                  maxHeight: '260px', 
                  overflowY: 'auto',
                  background: '#090D16',
                  border: '1px solid rgba(255, 255, 255, 0.22)',
                  borderRadius: '12px',
                  boxShadow: '0 20px 50px rgba(0, 0, 0, 0.95), 0 0 0 1px rgba(59, 130, 246, 0.3)'
                }}>
                  <div style={{ padding: '8px 12px', fontSize: '10px', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', fontFamily: 'var(--font-data)' }}>
                    Recent Telemetry Nodes
                  </div>
                  {recentSearches.map((res, i) => (
                    <div 
                      key={i} 
                      style={{ 
                        padding: '10px 12px', 
                        cursor: 'pointer', 
                        borderRadius: '8px',
                        display: 'flex', 
                        alignItems: 'center', 
                        gap: '10px',
                        transition: 'all 0.15s ease', 
                        fontSize: '12px',
                        fontFamily: 'var(--font-data)',
                        borderBottom: i < recentSearches.length - 1 ? '1px solid rgba(255, 255, 255, 0.05)' : 'none'
                      }}
                      onMouseDown={(e) => {
                        e.preventDefault(); // Prevents input blur
                        handleSelectLocation({ ...res, latitude: res.lat, longitude: res.lon, admin1: res.state });
                      }}
                      onMouseOver={(e) => {
                        e.currentTarget.style.backgroundColor = 'rgba(59, 130, 246, 0.2)';
                        e.currentTarget.style.transform = 'translateX(2px)';
                      }}
                      onMouseOut={(e) => {
                        e.currentTarget.style.backgroundColor = 'transparent';
                        e.currentTarget.style.transform = 'translateX(0px)';
                      }}
                    >
                      <Clock size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                      <div style={{ overflow: 'hidden' }}>
                        <div style={{ fontWeight: 600, color: '#ffffff' }}>{res.name}</div>
                        <div style={{ fontSize: '10px', color: 'rgba(255, 255, 255, 0.65)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: '1px' }}>
                          {res.state ? `${res.state}, ` : ''}{res.country || ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button className="icon-btn" onClick={handleLocateMe} title="Auto-detect Location">
              <Navigation size={14} style={{ color: 'var(--accent)' }} />
            </button>
            <div 
              className="icon-btn" 
              onClick={() => {
                trackGA('event', 'manual_sync', { location_name: location.name });
                fetchData(location.lat, location.lon, false);
              }} 
              title="Manual Sync Telemetry"
              style={{ position: 'relative' }}
            >
              <RefreshCw size={14} style={{ animation: isSyncing ? 'spin 1s linear infinite' : 'none', color: isSyncing ? '#60A5FA' : 'inherit' }} />
            </div>
          </div>
        </nav>

        {/* ── Real-Time Live Sync Status Bar ── */}
        {lastUpdated && currentTab === 'Home' && (
          <div style={{ 
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '16px',
            marginBottom: '10px',
            padding: '0 4px',
            fontFamily: 'var(--font-data)', 
            fontSize: '10.5px',
            letterSpacing: '0.05em', 
            color: 'var(--text-tertiary)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{
                width: '6px', height: '6px', borderRadius: '50%',
                background: isSyncing ? '#60A5FA' : '#10B981',
                boxShadow: isSyncing ? '0 0 8px #60A5FA' : '0 0 8px #10B981',
                animation: 'pulse-glow 1.5s infinite',
                flexShrink: 0
              }} />
              <span style={{ color: isSyncing ? '#60A5FA' : 'var(--text-secondary)', fontWeight: 500 }}>
                {isSyncing ? 'SYNCING LIVE TELEMETRY...' : 'LIVE AUTO-SYNC ACTIVE (120s)'}
              </span>
            </div>

            <div style={{ marginLeft: 'auto', opacity: 0.9 }}>
              LAST SYNC {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
          </div>
        )}

        {/* ── World Monitor Layout ── */}
        {currentTab === 'Home' ? (
          <main className="monitor-grid">
            {/* Meteorological Advisories & Hazard Warnings Banner */}
            <ErrorBoundary>
              <WeatherWarningsWidget 
                current={weatherData?.current}
                hourlyData={weatherData?.hourly}
                dailyData={weatherData?.daily}
              />
            </ErrorBoundary>

            {/* Row 1: Current Weather (span 4), Weather Details (span 4), Sun & Moon Tracker (span 4) */}
            <div className="grid-r1-c1 animate-in">
              <ErrorBoundary>
                <CurrentWeather 
                  weatherData={weatherData} 
                  locationName={location.name} 
                  lat={location.lat} 
                  lon={location.lon} 
                />
              </ErrorBoundary>
            </div>

            <div className="grid-r1-c2 animate-in delay-1">
              <ErrorBoundary>
                <WeatherDetails 
                  current={weatherData?.current} 
                  hourlyData={weatherData?.hourly} 
                  aqi={airQualityData?.current?.us_aqi} 
                />
              </ErrorBoundary>
            </div>

            <div className="grid-r1-c3 animate-in delay-2">
              <ErrorBoundary>
                <SunMoonTracker 
                  dailyData={weatherData?.daily} 
                  isDay={weatherData?.current?.is_day} 
                />
              </ErrorBoundary>
            </div>

            {/* Row 2: Hourly Forecast (span 8), Air Quality Panel (span 4) */}
            <div className="grid-r2-c1 animate-in delay-3">
              <ErrorBoundary>
                <HourlyForecast 
                  hourlyData={weatherData?.hourly} 
                />
              </ErrorBoundary>
            </div>

            <div className="grid-r2-c2 animate-in delay-3">
              <ErrorBoundary>
                <AirQualityPanel 
                  airQualityData={airQualityData} 
                />
              </ErrorBoundary>
            </div>

            {/* Row 3: RadarMap (span 7), DailyForecast (span 5) */}
            <div id="radar" className="grid-r3-c1 animate-in delay-4">
              <ErrorBoundary>
                <RadarMap 
                  lat={location.lat} 
                  lon={location.lon} 
                  locationName={location.name} 
                />
              </ErrorBoundary>
            </div>

            <div className="grid-r3-c2 animate-in delay-4">
              <ErrorBoundary>
                <DailyForecast 
                  dailyData={weatherData?.daily} 
                />
              </ErrorBoundary>
            </div>

            {/* Row 4: Smart Rain Predictor Widget (span 12) */}
            <div id="rain-predictor" className="grid-r4-c1 animate-in delay-5">
              <ErrorBoundary><WillItRainWidget hourlyData={weatherData?.hourly} /></ErrorBoundary>
            </div>

            {/* Row 5: Model Comparison (span 12) */}
            <div id="models" className="grid-r4-c1 animate-in delay-5">
              <ErrorBoundary><ModelComparison multiModel={weatherData?.multiModel} /></ErrorBoundary>
            </div>

            {/* Row 6: HomeNewsFeed (span 12) */}
            <div id="news" className="grid-r4-c1 animate-in delay-5">
              <ErrorBoundary><HomeNewsFeed location={location} /></ErrorBoundary>
            </div>
          </main>
        ) : (
          <NewsHub location={location} />
        )}

        {/* ── High-Tech Telemetry Glass Footer ── */}
        <footer style={{
          marginTop: '32px',
          marginBottom: '16px',
          padding: '16px 20px',
          background: 'rgba(12, 17, 28, 0.72)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '16px',
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <img src="/logo.svg" alt="NexusWX" style={{ width: '20px', height: '20px', borderRadius: '4px' }} />
              <h2 className="font-data" style={{ margin: 0, fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600, letterSpacing: '0.06em' }}>
                NEXUSWX LIVE WEATHER TELEMETRY // BUILT BY ALOYSIUS PATTATH
              </h2>
            </div>
            <nav aria-label="Footer navigation" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontFamily: 'var(--font-data)', fontSize: '11px' }}>
              <a href="#radar" onClick={() => setCurrentTab('Home')} style={{ color: 'var(--text-tertiary)', textDecoration: 'none' }}>Live Radar</a>
              <a href="#rain-predictor" onClick={() => setCurrentTab('Home')} style={{ color: 'var(--text-tertiary)', textDecoration: 'none' }}>Rain Predictor</a>
              <a href="#models" onClick={() => setCurrentTab('Home')} style={{ color: 'var(--text-tertiary)', textDecoration: 'none' }}>Model Consensus</a>
              <a href="#news" onClick={() => setCurrentTab('News')} style={{ color: 'var(--text-tertiary)', textDecoration: 'none' }}>Weather News</a>
              <a href="/guides/" style={{ color: 'var(--text-tertiary)', textDecoration: 'none' }}>Weather Guides</a>
              <a href="/sitemap.xml" style={{ color: 'var(--text-tertiary)', textDecoration: 'none' }}>Sitemap</a>
            </nav>
          </div>

          {/* Social Profile Links */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <a 
              href="https://github.com/aloysiuspattath" 
              target="_blank" 
              rel="noreferrer"
              title="GitHub Profile"
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '6px 12px', borderRadius: '8px',
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                color: 'var(--text-primary)',
                textDecoration: 'none',
                fontFamily: 'var(--font-data)',
                fontSize: '11px',
                fontWeight: 500,
                transition: 'all 0.2s ease'
              }}
              onMouseOver={(e) => {
                e.currentTarget.style.background = 'rgba(59, 130, 246, 0.15)';
                e.currentTarget.style.borderColor = 'rgba(59, 130, 246, 0.4)';
                e.currentTarget.style.transform = 'translateY(-1px)';
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.03)';
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                e.currentTarget.style.transform = 'translateY(0)';
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#60A5FA" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
                <path d="M9 18c-4.51 2-5-2-7-2" />
              </svg>
              <span>GitHub</span>
            </a>

            <a 
              href="https://www.linkedin.com/in/aloysiuspattath" 
              target="_blank" 
              rel="noreferrer"
              title="LinkedIn Profile"
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '6px 12px', borderRadius: '8px',
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                color: 'var(--text-primary)',
                textDecoration: 'none',
                fontFamily: 'var(--font-data)',
                fontSize: '11px',
                fontWeight: 500,
                transition: 'all 0.2s ease'
              }}
              onMouseOver={(e) => {
                e.currentTarget.style.background = 'rgba(59, 130, 246, 0.15)';
                e.currentTarget.style.borderColor = 'rgba(59, 130, 246, 0.4)';
                e.currentTarget.style.transform = 'translateY(-1px)';
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.03)';
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                e.currentTarget.style.transform = 'translateY(0)';
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#60A5FA" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
                <rect x="2" y="9" width="4" height="12" />
                <circle cx="4" cy="4" r="2" />
              </svg>
              <span>LinkedIn</span>
            </a>

            <a 
              href="https://techfliq.com" 
              target="_blank" 
              rel="noreferrer"
              title="Techfliq Official"
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '6px 12px', borderRadius: '8px',
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                color: 'var(--text-primary)',
                textDecoration: 'none',
                fontFamily: 'var(--font-data)',
                fontSize: '11px',
                fontWeight: 500,
                transition: 'all 0.2s ease'
              }}
              onMouseOver={(e) => {
                e.currentTarget.style.background = 'rgba(59, 130, 246, 0.15)';
                e.currentTarget.style.borderColor = 'rgba(59, 130, 246, 0.4)';
                e.currentTarget.style.transform = 'translateY(-1px)';
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.03)';
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                e.currentTarget.style.transform = 'translateY(0)';
              }}
            >
              <Globe size={13} style={{ color: '#10B981' }} />
              <span>Techfliq</span>
            </a>
          </div>
        </footer>
      </div>
    </>
  );
}
