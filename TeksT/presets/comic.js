export default [
  {
    "id": "comic-boom-outline",
    "name": "BOOM! Double Ink",
    "category": "comic",
    "sampleText": "BOOM!",
    "description": "Fiery orange-red comic brush lettering with tight dark ink stroke and crisp white outer sticker outline.",
    "typography": {
      "fontFamily": "Permanent Marker",
      "fontPostScript": "PermanentMarker-Regular",
      "fontSize": 84,
      "tracking": 15,
      "leading": 82,
      "horizontalScale": 102,
      "verticalScale": 110,
      "allCaps": true
    },
    "warp": {
      "style": "rise",
      "mode": "native",
      "bend": 22,
      "horizontalDistortion": 10,
      "verticalDistortion": 8,
      "direction": "horizontal"
    },
    "fill": {
      "type": "gradient",
      "gradientType": "linear",
      "angle": -90,
      "solidColor": "#FF5E1A",
      "stops": [
        { "position": 0, "color": "#FF7B1C" },
        { "position": 55, "color": "#E63917" },
        { "position": 100, "color": "#B91C1C" }
      ]
    },
    "stroke": {
      "enabled": true,
      "color": "#111113",
      "width": 7,
      "position": "outside",
      "multiStroke": true,
      "secondaryColor": "#FFFFFF",
      "secondaryWidth": 13
    },
    "shadow": {
      "dropShadow": {
        "enabled": true,
        "color": "#000000",
        "opacity": 95,
        "angle": 135,
        "distance": 8,
        "blur": 2,
        "spread": 70
      },
      "innerShadow": { "enabled": false, "color": "#FFFFFF", "opacity": 40, "angle": -90, "distance": 2, "blur": 2 }
    },
    "effects": {
      "outerGlow": { "enabled": true, "color": "#DC2626", "opacity": 55, "size": 10 },
      "innerGlow": { "enabled": false, "color": "#FFFFFF", "opacity": 40, "size": 4 },
      "bevelEmboss": { "enabled": false, "depth": 100, "size": 4, "angle": 120 },
      "satin": { "enabled": false, "color": "#000000", "opacity": 25, "distance": 6 }
    },
    "fontAlternatives": ["Bangers", "Anton", "Luckiest Guy"]
  },
  {
    "id": "comic-thud-violet",
    "name": "THUD! Heavy Drop",
    "category": "comic",
    "sampleText": "THUD",
    "description": "Webtoon-style tall condensed impact with violet-to-crimson gradient, crisp white border, and heavy bulge.",
    "typography": {
      "fontFamily": "Anton",
      "fontPostScript": "Anton-Regular",
      "fontSize": 88,
      "tracking": 10,
      "leading": 84,
      "horizontalScale": 94,
      "verticalScale": 122,
      "allCaps": true
    },
    "warp": {
      "style": "bulge",
      "mode": "native",
      "bend": 38,
      "horizontalDistortion": 0,
      "verticalDistortion": 16,
      "direction": "horizontal"
    },
    "fill": {
      "type": "gradient",
      "gradientType": "linear",
      "angle": -90,
      "solidColor": "#4F46E5",
      "stops": [
        { "position": 0, "color": "#4338CA" },
        { "position": 50, "color": "#7E22CE" },
        { "position": 100, "color": "#BE185D" }
      ]
    },
    "stroke": {
      "enabled": true,
      "color": "#FFFFFF",
      "width": 7,
      "position": "outside",
      "multiStroke": false,
      "secondaryColor": "#1E1B4B",
      "secondaryWidth": 12
    },
    "shadow": {
      "dropShadow": {
        "enabled": true,
        "color": "#09090B",
        "opacity": 65,
        "angle": 135,
        "distance": 6,
        "blur": 6,
        "spread": 0
      },
      "innerShadow": { "enabled": false, "color": "#FFFFFF", "opacity": 40, "angle": -90, "distance": 2, "blur": 2 }
    },
    "effects": {
      "outerGlow": { "enabled": false, "color": "#7E22CE", "opacity": 40, "size": 10 },
      "innerGlow": { "enabled": false, "color": "#FFFFFF", "opacity": 30, "size": 4 },
      "bevelEmboss": { "enabled": false, "depth": 100, "size": 4, "angle": 120 },
      "satin": { "enabled": false, "color": "#000000", "opacity": 25, "distance": 6 }
    },
    "fontAlternatives": ["Bangers", "Oswald", "Syne"]
  },
  {
    "id": "comic-kaboom-impact",
    "name": "KABOOM! Impact",
    "category": "comic",
    "sampleText": "KABOOM!",
    "description": "High-contrast yellow-to-red explosive comic burst with heavy black outline and hard offset shadow.",
    "typography": {
      "fontFamily": "Bangers",
      "fontPostScript": "Bangers-Regular",
      "fontSize": 88,
      "tracking": 40,
      "leading": 84,
      "horizontalScale": 108,
      "verticalScale": 115,
      "allCaps": true
    },
    "warp": {
      "style": "bulge",
      "mode": "native",
      "bend": 42,
      "horizontalDistortion": 10,
      "verticalDistortion": 18,
      "direction": "horizontal"
    },
    "fill": {
      "type": "gradient",
      "gradientType": "linear",
      "angle": -90,
      "solidColor": "#FFE600",
      "stops": [
        { "position": 0, "color": "#FFF23B" },
        { "position": 55, "color": "#FF9800" },
        { "position": 100, "color": "#E51919" }
      ]
    },
    "stroke": {
      "enabled": true,
      "color": "#0F0F12",
      "width": 10,
      "position": "outside",
      "multiStroke": true,
      "secondaryColor": "#FFFFFF",
      "secondaryWidth": 16
    },
    "shadow": {
      "dropShadow": {
        "enabled": true,
        "color": "#000000",
        "opacity": 100,
        "angle": 135,
        "distance": 12,
        "blur": 0,
        "spread": 100
      },
      "innerShadow": { "enabled": false, "color": "#FFFFFF", "opacity": 40, "angle": -90, "distance": 3, "blur": 0 }
    },
    "effects": {
      "outerGlow": { "enabled": false, "color": "#FF9800", "opacity": 65, "size": 14 },
      "innerGlow": { "enabled": true, "color": "#FFFFFF", "opacity": 45, "size": 4 },
      "bevelEmboss": { "enabled": false, "depth": 120, "size": 5, "angle": 120 },
      "satin": { "enabled": false, "color": "#FF4500", "opacity": 35, "distance": 8 }
    },
    "fontAlternatives": ["Anton", "Permanent Marker", "Luckiest Guy"]
  },
  {
    "id": "comic-zap-bolt",
    "name": "ZAP! Electric Bolt",
    "category": "comic",
    "sampleText": "ZAP!!",
    "description": "Sharp kinetic slant with electric cyan-white gradient and razor black-blue double outline.",
    "typography": {
      "fontFamily": "Black Ops One",
      "fontPostScript": "BlackOpsOne-Regular",
      "fontSize": 82,
      "tracking": 25,
      "leading": 80,
      "horizontalScale": 100,
      "verticalScale": 110,
      "allCaps": true
    },
    "warp": {
      "style": "slant",
      "mode": "custom",
      "bend": 28,
      "horizontalDistortion": 26,
      "verticalDistortion": -12,
      "direction": "horizontal"
    },
    "fill": {
      "type": "gradient",
      "gradientType": "linear",
      "angle": 110,
      "solidColor": "#00E5FF",
      "stops": [
        { "position": 0, "color": "#FFFFFF" },
        { "position": 45, "color": "#26E6FF" },
        { "position": 100, "color": "#0072FF" }
      ]
    },
    "stroke": {
      "enabled": true,
      "color": "#091124",
      "width": 8,
      "position": "outside",
      "multiStroke": true,
      "secondaryColor": "#FFE600",
      "secondaryWidth": 13
    },
    "shadow": {
      "dropShadow": {
        "enabled": true,
        "color": "#060B19",
        "opacity": 95,
        "angle": 145,
        "distance": 10,
        "blur": 2,
        "spread": 80
      },
      "innerShadow": { "enabled": false, "color": "#FFFFFF", "opacity": 50, "angle": 90, "distance": 2, "blur": 2 }
    },
    "effects": {
      "outerGlow": { "enabled": true, "color": "#38BDF8", "opacity": 65, "size": 16 },
      "innerGlow": { "enabled": false, "color": "#FFFFFF", "opacity": 40, "size": 4 },
      "bevelEmboss": { "enabled": false, "depth": 100, "size": 4, "angle": 120 },
      "satin": { "enabled": false, "color": "#000000", "opacity": 30, "distance": 6 }
    },
    "fontAlternatives": ["Bangers", "Russo One", "Chakra Petch"]
  },
  {
    "id": "comic-whoosh-speed",
    "name": "WHOOSH! Speed Rise",
    "category": "comic",
    "sampleText": "WHOOSH!",
    "description": "Forward-rushing perspective rise for action panels and motion trails.",
    "typography": {
      "fontFamily": "Anton",
      "fontPostScript": "Anton-Regular",
      "fontSize": 74,
      "tracking": 60,
      "leading": 72,
      "horizontalScale": 112,
      "verticalScale": 96,
      "allCaps": true
    },
    "warp": {
      "style": "rise",
      "mode": "native",
      "bend": 24,
      "horizontalDistortion": 32,
      "verticalDistortion": 0,
      "direction": "horizontal"
    },
    "fill": {
      "type": "gradient",
      "gradientType": "linear",
      "angle": 0,
      "solidColor": "#FFFFFF",
      "stops": [
        { "position": 0, "color": "#FF3B30" },
        { "position": 60, "color": "#FF9500" },
        { "position": 100, "color": "#FFFFFF" }
      ]
    },
    "stroke": {
      "enabled": true,
      "color": "#141418",
      "width": 7,
      "position": "outside",
      "multiStroke": false,
      "secondaryColor": "#FFFFFF",
      "secondaryWidth": 11
    },
    "shadow": {
      "dropShadow": {
        "enabled": true,
        "color": "#141418",
        "opacity": 90,
        "angle": 170,
        "distance": 14,
        "blur": 0,
        "spread": 100
      },
      "innerShadow": { "enabled": false, "color": "#FFFFFF", "opacity": 40, "angle": 90, "distance": 2, "blur": 2 }
    },
    "effects": {
      "outerGlow": { "enabled": false, "color": "#FF9500", "opacity": 50, "size": 10 },
      "innerGlow": { "enabled": false, "color": "#FFFFFF", "opacity": 40, "size": 4 },
      "bevelEmboss": { "enabled": false, "depth": 100, "size": 4, "angle": 120 },
      "satin": { "enabled": false, "color": "#000000", "opacity": 25, "distance": 6 }
    },
    "fontAlternatives": ["Bangers", "Oswald", "Bebas Neue"]
  }
]
;
