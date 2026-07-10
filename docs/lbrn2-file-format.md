# LightBurn .lbrn2 File Format Reference

> Reverse-engineered from real .lbrn2 files and the [meerk40t](https://github.com/meerk40t/meerk40t) open-source lbrn parser (`meerk40t/extra/lbrn.py`).
> LightBurn has confirmed the format is **undocumented but intentionally XML** so people can hack/create them.

---

## 1. Root Element: `<LightBurnProject>`

```xml
<?xml version="1.0" encoding="UTF-8"?>
<LightBurnProject AppVersion="1.6.03" FormatVersion="1" MaterialHeight="0" MirrorX="False" MirrorY="False">
  ...
</LightBurnProject>
```

| Attribute        | Type   | Description |
|------------------|--------|-------------|
| `AppVersion`     | string | LightBurn version that created the file (e.g. `"1.6.03"`) |
| `FormatVersion`  | int    | Format version. `0` = original .lbrn, `1` = optimized .lbrn2 |
| `MaterialHeight` | float  | Material height in mm (usually `"0"`) |
| `MirrorX`        | bool   | Mirror X axis (`"True"` / `"False"`) |
| `MirrorY`        | bool   | Mirror Y axis (`"True"` / `"False"`) |

---

## 2. Cut Settings (Layers): `<CutSetting>`

Cut settings define laser parameters for each layer. Shapes reference layers by `CutIndex`.

```xml
<CutSetting type="Cut">
    <index Value="0"/>
    <name Value="C00"/>
    <maxPower Value="80"/>
    <maxPower2 Value="20"/>
    <speed Value="10"/>
    <priority Value="0"/>
    <numPasses Value="1"/>
</CutSetting>
```

### CutSetting Attributes

| Attribute on `<CutSetting>` | Values | Description |
|------------------------------|--------|-------------|
| `type` | `"Cut"`, `"Scan"`, `"Image"` | Operation mode |

### Child Elements (all use `Value` attribute)

| Element      | Type  | Description |
|--------------|-------|-------------|
| `index`      | int   | Layer index (0-29 typically). Maps to LightBurn's color palette. **This is how shapes reference their layer.** |
| `name`       | str   | Layer display name (e.g. `"C00"`, `"C10"`) |
| `maxPower`   | float | Maximum power as **percentage** (0-100). In meerk40t parser, multiplied by 10 for internal use. |
| `maxPower2`  | float | Maximum power for second laser tube (if applicable) |
| `minPower`   | float | Minimum power percentage |
| `minPower2`  | float | Minimum power for second tube |
| `speed`      | float | Speed in **mm/s** |
| `numPasses`  | int   | Number of passes |
| `priority`   | int   | Cut order priority |
| `frequency`  | float | Pulse frequency (for fiber/CO2) |
| `perfLen`    | float | Perforation cut length |
| `perfSkip`   | float | Perforation skip length |
| `dotTime`    | float | Dot mode time (ms) |

### Operation Types Mapping

| `type` Value | LightBurn Mode | Description |
|--------------|----------------|-------------|
| `"Cut"`      | Line           | Vector cutting - follows paths |
| `"Scan"`     | Fill/Scan      | Raster fill - fills enclosed areas |
| `"Image"`    | Image          | Image engraving (used with `CutSetting_Img`) |

**Note:** "Fill+Line" mode in LightBurn UI is achieved by having sub-layers — not a separate type.

### Scan-Specific Settings

| Element         | Type  | Description |
|-----------------|-------|-------------|
| `interval`      | float | Line interval/spacing in mm (for scan/fill mode) |
| `crossHatch`    | bool  | Enable cross-hatching (`0`/`1`) |
| `overscan`      | float | Overscan distance in mm |
| `scanAngle`     | float | Scan angle in degrees |
| `fillAllAtOnce` | bool  | Fill all shapes at once vs individually |

---

## 3. Layer Index to Color Mapping

LightBurn uses a fixed color palette. The `index` in `CutSetting` maps to these colors:

| Index | Color    | Hex       |
|-------|----------|-----------|
| 0     | Black    | `#000000` |
| 1     | Blue     | `#0000FF` |
| 2     | Red      | `#FF0000` |
| 3     | Green    | `#00E000` |
| 4     | Yellow   | `#FFFF00` |
| 5     | Magenta  | `#FF00FF` |
| 6     | Cyan     | `#00FFFF` |
| 7     | Lt Green | `#80FF80` |
| 8-29  | Various  | (additional palette colors) |

Shapes reference their layer via `CutIndex="N"` matching the `<index Value="N"/>` in a `CutSetting`.

---

## 4. Shapes

### 4.1 Shape Element

All geometry is wrapped in `<Shape>` elements:

```xml
<Shape Type="Path" CutIndex="0">
    <XForm>1 0 0 1 10.5 20.3</XForm>
    <VertList>...</VertList>
    <PrimList>...</PrimList>
</Shape>
```

| Attribute     | Type   | Description |
|---------------|--------|-------------|
| `Type`        | string | Shape type (see below) |
| `CutIndex`    | int    | Which CutSetting layer this shape belongs to |
| `VertID`      | int    | Vertex ID (used for internal referencing) |
| `PrimID`      | int    | Primitive ID (used for internal referencing) |

### 4.2 Shape Types

| Type        | Description | Extra Attributes |
|-------------|-------------|------------------|
| `"Path"`    | Arbitrary path (bezier curves + lines) | — |
| `"Rect"`    | Rectangle | `W`, `H` (width, height centered on origin) |
| `"Ellipse"` | Ellipse/Circle | `Rx`, `Ry` (radii, centered on origin) |
| `"Polygon"` | Regular polygon | `Rx`, `Ry`, `N` (number of sides) |
| `"Text"`    | Text shape | `Str`, `Font`, `HasBackupPath` |
| `"Bitmap"`  | Embedded image | `Data` (base64), `W`, `H` |
| `"Group"`   | Groups other shapes | Contains child `<Shape>` elements |

### 4.3 Transform: `<XForm>`

A 2D affine transform matrix as **6 space-separated floats**: `a b c d tx ty`

```xml
<XForm>1 0 0 1 50.0 75.0</XForm>
```

This is equivalent to the SVG/CSS matrix: `matrix(a, b, c, d, tx, ty)`
- Identity: `1 0 0 1 0 0`
- Translation only: `1 0 0 1 tx ty`
- Scale: `sx 0 0 sy 0 0`

**All coordinates are in millimeters.**

### 4.4 Vertex List: `<VertList>` (FormatVersion 1 / .lbrn2)

Compact encoding of vertices with optional Bézier control points:

```
V<x> <y>c0x<cx0>c0y<cy0>c1x<cx1>c1y<cy1>
```

| Token  | Meaning |
|--------|---------|
| `V`    | Start of a new vertex |
| `x y`  | Vertex position (space-separated floats) |
| `c0x`, `c0y` | Outgoing control point (cubic Bézier) |
| `c1x`, `c1y` | Incoming control point (cubic Bézier) |
| `S`    | Smooth flag |

When control points are absent or set to `1`, the segment is a straight line.

**Example — a simple rectangle at (0,0) 100x50mm:**
```
V0 0c0x1c1x1V100 0c0x1c1x1V100 50c0x1c1x1V0 50c0x1c1x1
```

### 4.5 Primitive List: `<PrimList>` (FormatVersion 1 / .lbrn2)

Defines how vertices connect:

```
L<from> <to>    — Line segment
B<from> <to>    — Bézier curve (uses c0/c1 control points)
LineClosed      — All vertices connected as lines, closed path
```

**Example — closed rectangle (4 vertices):**
```
L0 1L1 2L2 3L3 0
```

**Example — path with curves and lines:**
```
B0 1L1 2B2 3L3 0
```

### 4.6 Vertices in FormatVersion 0 (.lbrn)

Uses XML elements instead of compact encoding:

```xml
<V vx="10.5" vy="20.3" c0x="11" c0y="21" c1x="10" c1y="20"/>
<P T="L" p0="0" p1="1"/>
```

---

## 5. Other Elements

### Thumbnail
```xml
<Thumbnail Source="<base64-encoded-PNG>"/>
```

### UI Preferences
```xml
<UIPrefs>
    <Optimize_ByLayer Value="0"/>
    <Optimize_ByGroup Value="-1"/>
    <Optimize_ByPriority Value="1"/>
    <Optimize_InnerToOuter Value="1"/>
    <Optimize_ReduceTravel Value="1"/>
    <Optimize_AllowReverse Value="1"/>
    <Optimize_RemoveOverlaps Value="0"/>
    ...
</UIPrefs>
```

### Variable Text
```xml
<VariableText>
    <Start Value="0"/>
    <End Value="999"/>
    <Current Value="0"/>
    <Increment Value="1"/>
    <AutoAdvance Value="0"/>
</VariableText>
```

### Notes
```xml
<Notes ShowOnLoad="0" Notes=""/>
```

---

## 6. Complete Minimal Example

A valid .lbrn2 file with **3 layers** (cut, scan/fill, engrave line) and multiple shapes:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<LightBurnProject AppVersion="1.6.00" FormatVersion="1" MaterialHeight="0" MirrorX="False" MirrorY="False">
    <VariableText>
        <Start Value="0"/>
        <End Value="999"/>
        <Current Value="0"/>
        <Increment Value="1"/>
        <AutoAdvance Value="0"/>
    </VariableText>
    <UIPrefs>
        <Optimize_ByLayer Value="1"/>
        <Optimize_ByPriority Value="1"/>
        <Optimize_InnerToOuter Value="1"/>
        <Optimize_ReduceTravel Value="1"/>
        <Optimize_AllowReverse Value="1"/>
        <Optimize_RemoveOverlaps Value="0"/>
    </UIPrefs>

    <!-- Layer 0 (Black): CUT mode, 10mm/s, 80% power, 1 pass -->
    <CutSetting type="Cut">
        <index Value="0"/>
        <name Value="C00"/>
        <maxPower Value="80"/>
        <maxPower2 Value="20"/>
        <speed Value="10"/>
        <numPasses Value="1"/>
        <priority Value="2"/>
    </CutSetting>

    <!-- Layer 1 (Blue): SCAN/FILL mode, 200mm/s, 30% power, 1 pass -->
    <CutSetting type="Scan">
        <index Value="1"/>
        <name Value="C01"/>
        <maxPower Value="30"/>
        <maxPower2 Value="20"/>
        <speed Value="200"/>
        <numPasses Value="1"/>
        <priority Value="0"/>
        <interval Value="0.1"/>
    </CutSetting>

    <!-- Layer 2 (Red): CUT/LINE mode, 150mm/s, 20% power, 2 passes -->
    <CutSetting type="Cut">
        <index Value="2"/>
        <name Value="C02"/>
        <maxPower Value="20"/>
        <maxPower2 Value="20"/>
        <speed Value="150"/>
        <numPasses Value="2"/>
        <priority Value="1"/>
    </CutSetting>

    <!-- Shape 1: Rectangle on Layer 0 (Cut) — 100x60mm at position (10,10) -->
    <Shape Type="Rect" CutIndex="0" W="100" H="60">
        <XForm>1 0 0 1 60 40</XForm>
    </Shape>

    <!-- Shape 2: Circle (Ellipse) on Layer 1 (Scan/Fill) — radius 20mm at (60,40) -->
    <Shape Type="Ellipse" CutIndex="1" Rx="20" Ry="20">
        <XForm>1 0 0 1 60 40</XForm>
    </Shape>

    <!-- Shape 3: Triangle path on Layer 2 (Line engrave) — at (60,40) -->
    <Shape Type="Path" CutIndex="2">
        <XForm>1 0 0 1 60 40</XForm>
        <VertList>V-30 20c0x1c1x1V30 20c0x1c1x1V0 -25c0x1c1x1</VertList>
        <PrimList>LineClosed</PrimList>
    </Shape>

    <!-- Shape 4: Bézier curve path on Layer 2 (Line engrave) -->
    <Shape Type="Path" CutIndex="2">
        <XForm>1 0 0 1 0 0</XForm>
        <VertList>V10 80c0x20c0y70c1x1V50 80c0x1c1x40c1y70V50 100c0x1c1x1V10 100c0x1c1x1</VertList>
        <PrimList>B0 1L1 2L2 3L3 0</PrimList>
    </Shape>

    <Notes ShowOnLoad="0" Notes=""/>
</LightBurnProject>
```

---

## 7. Key Rules for Programmatic Generation

1. **Coordinates are in millimeters** — all positions, sizes, and speeds.
2. **Shapes are centered on origin** — `Rect` with `W="100" H="60"` extends from (-50,-30) to (50,30). Use `<XForm>` to translate to final position.
3. **Power is 0-100 percentage** — not 0-1000 like some controllers use internally.
4. **Speed is in mm/s** — not mm/min.
5. **CutIndex links shapes to layers** — every shape needs a `CutIndex` that matches a `<CutSetting>`'s `<index>`.
6. **VertList/PrimList are required for Path shapes** — Rect, Ellipse, Polygon don't need them.
7. **`c0x1c1x1` means "no control points"** — this is the convention for straight-line vertices. The `1` is a sentinel value indicating no curve.
8. **FormatVersion 1** is the .lbrn2 format — uses compact VertList/PrimList encoding.
9. **Multiple shapes can share the same CutIndex** — they all get the same laser settings.
10. **Thumbnail is optional** — LightBurn will regenerate it when the file is opened.

---

## Sources

- **meerk40t lbrn parser**: https://github.com/meerk40t/meerk40t/blob/main/meerk40t/extra/lbrn.py  
  (Full XML parsing implementation for .lbrn and .lbrn2 — definitive reference for attribute names and structure)
- **LightBurn Forum**: https://forum.lightburnsoftware.com — multiple topics confirm format is XML, undocumented but hackable
- **Real .lbrn2 sample**: https://gist.github.com/leetrout/dc07da0ff45305693db990052fcddb22
- **LightBurn Forum — "Is LightBurn File Format documented?"**: LightBurn staff confirmed: *"It's not documented, but it's not horrible to read. LBRN was written to be human readable so people would be able to hack/create them."*
