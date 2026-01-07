# Unused Local Components — Figma Plugin

A high-performance Figma plugin that detects and lists unused local components in the current Figma file. Optimized for large files with thousands of components.

## Features

- ✅ **Fast scanning** - Optimized for performance with early exit and page-by-page processing
- ✅ **First-page components only** - Scans components on the first page for maximum speed
- ✅ **Dark mode support** - Automatically adapts to your system theme
- ✅ **Progress tracking** - Real-time progress with step-by-step status updates
- ✅ **Cancellable scans** - Stop long-running scans and get partial results
- ✅ **Detailed logging** - View comprehensive scan logs for debugging
- ✅ **Component sets & variants** - Handles component sets and variants correctly
- ✅ **Click to select** - Click any component to select and focus on it
- ✅ **Modern UI** - Clean dashboard interface optimized for designers

## Important Note

⚠️ **This plugin only scans components on the first page** for optimal performance. Make sure all components you want to check are on the first page of your file.

## Setup

### Prerequisites

- Node.js installed
- TypeScript compiler

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/Deerop-iO/unused-local-component-finder.git
   cd unused-local-component-finder
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Compile TypeScript files:
   ```bash
   npm run build
   # or
   tsc
   ```

   This will generate:
   - `code.js` (from `code.ts`)
   - `ui.js` (from `ui.ts`)

### Loading in Figma

1. Open Figma Desktop
2. Go to **Plugins** → **Development** → **Import plugin from manifest...**
3. Select the `manifest.json` file from this directory
4. The plugin will appear in your plugins menu

## Usage

1. **Prepare your file**: Make sure all components you want to check are on the first page
2. **Run the plugin**: **Plugins** → **Unused Local Components**
3. **Start scan**: Click "Start Scan" in the plugin UI
4. **View results**: Unused components will be listed with their type and page location
5. **Select components**: Click any component in the list to select and focus on it
6. **View log**: Click "Show log" to see detailed scan information
7. **Stop scan**: Use the "Stop" button to cancel long-running scans (returns partial results)

## How It Works

1. **Step 1**: Scans the first page for all `COMPONENT` and `COMPONENT_SET` nodes
2. **Step 2**: Scans all pages for `INSTANCE` nodes and maps them to their `mainComponent`
3. **Step 3**: (Skipped) Only first-page components are tracked for performance
4. **Step 4**: Identifies components with zero instance references

### Performance Optimizations

- **First-page components only**: Only tracks components on the first page
- **Early exit**: Stops scanning if all components are found to be in use
- **Page-by-page processing**: Processes pages individually to reduce memory usage
- **Batch processing**: Processes instances in batches for better performance
- **Variant filtering**: Excludes individual variants from results (only shows component sets)

## UI Features

- **Dark mode**: Automatically switches based on system preferences
- **Progress tracking**: Shows step-by-step progress with page information
- **Elapsed time**: Displays how long the scan has been running
- **Status card**: Clear visual feedback during scanning
- **Partial results**: Shows "Partial Results" badge when scan is stopped early
- **Log viewer**: Modal dialog showing detailed scan log with timestamps

## File Structure

```
/unused-component-finder
  ├── manifest.json      # Plugin configuration
  ├── code.ts            # Main plugin logic (compiles to code.js)
  ├── ui.html             # Plugin UI markup
  ├── tsconfig.json      # TypeScript configuration
  ├── package.json       # Dependencies
  └── README.md          # This file
```

## Development

### TypeScript Configuration

The project uses TypeScript with the following configuration:
- Target: ES2017
- Module: ESNext
- Strict mode enabled

### Building

```bash
# Compile TypeScript
tsc

# Or use npm script (if configured)
npm run build
```

### Testing

1. Make changes to `.ts` files
2. Recompile: `tsc`
3. Reload plugin in Figma (right-click plugin → Reload)

## Important Notes

- ⚠️ Only detects usage within the **current file**
- ⚠️ Cannot see usage in other files or published libraries
- ⚠️ Detached instances are **not** counted as usage
- ⚠️ Only scans components on the **first page**
- ✅ Safe to use — never auto-deletes components
- ✅ Returns partial results if scan is cancelled

## License

ISC

## Repository

https://github.com/Deerop-iO/unused-local-component-finder
